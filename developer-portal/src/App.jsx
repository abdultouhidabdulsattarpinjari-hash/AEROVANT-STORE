import React, { useEffect, useState } from 'react';
import { apiRequest, getToken, setToken } from './api.js';

function formatBytes(n) {
  const v = Number(n || 0);
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / (1024 * 1024)).toFixed(2)} MB`;
}

function statusBadge(st) {
  if (['PUBLISHED', 'VERIFIED', 'APPROVED', 'CLEAN', 'PASSED'].includes(st)) return 'badge badge-ok';
  if (['REJECTED', 'SUSPENDED', 'BLOCKED', 'MALICIOUS', 'FLAGGED'].includes(st)) return 'badge badge-bad';
  return 'badge badge-warn';
}

export default function App() {
  const [me, setMe] = useState(null);
  const [booting, setBooting] = useState(true);
  const [authMode, setAuthMode] = useState('login');
  const [tab, setTab] = useState('dashboard');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Auth form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');

  // Portal data
  const [dashboard, setDashboard] = useState(null);
  const [categories, setCategories] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [analytics, setAnalytics] = useState([]);

  // Developer registration form
  const [devForm, setDevForm] = useState({
    developerName: '',
    accountType: 'INDIVIDUAL',
    organizationName: '',
    supportEmail: '',
    phoneNumber: '',
    websiteUrl: '',
    countryCode: '',
    bio: '',
    agreementAccepted: false,
  });

  // New app form
  const [appForm, setAppForm] = useState({
    name: '',
    packageName: '',
    shortDescription: '',
    description: '',
    categoryId: '',
    appType: 'APP',
    privacyPolicyUrl: '',
    contentRating: 'EVERYONE',
  });

  // Upload APK/AAB form
  const [uploadForm, setUploadForm] = useState({
    appId: '',
    versionName: '',
    versionCode: '',
    minAndroidSdk: '24',
    changelog: '',
    artifactType: 'APK',
    file: null,
  });
  const [lastScan, setLastScan] = useState(null);

  // Verification evidence
  const [verifForm, setVerifForm] = useState({ verificationType: 'IDENTITY', evidenceRef: '' });

  // Asset upload
  const [assetForm, setAssetForm] = useState({ appId: '', assetType: 'ICON', file: null });

  const [themePref, setThemePref] = useState(() => {
    try { return localStorage.getItem('color-scheme') || 'system'; } catch { return 'system'; }
  });

  function applyTheme(next) {
    setThemePref(next);
    const meta = document.querySelector('meta[name="color-scheme"]');
    try {
      if (next === 'system') { localStorage.removeItem('color-scheme'); if (meta) meta.content = 'light dark'; }
      else { localStorage.setItem('color-scheme', next); if (meta) meta.content = next; }
    } catch { /* ignore */ }
  }

  async function loadSession() {
    if (!getToken()) { setBooting(false); return; }
    try {
      const data = await apiRequest('/auth/me');
      setMe(data);
    } catch {
      setToken('');
    } finally {
      setBooting(false);
    }
  }

  useEffect(() => { loadSession(); }, []);

  async function loadPortalData() {
    if (!me) return;
    try {
      const catResp = await apiRequest('/store/categories');
      setCategories(catResp.categories || []);
      if (me.developerProfile) {
        const [d, s, a] = await Promise.all([
          apiRequest('/developer/dashboard'),
          apiRequest('/developer/submissions'),
          apiRequest('/developer/analytics'),
        ]);
        setDashboard(d);
        setSubmissions(s.submissions || []);
        setAnalytics(a.apps || []);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { if (me) loadPortalData(); }, [me]);

  async function handleAuth(e) {
    e.preventDefault();
    setError('');
    try {
      const path = authMode === 'login' ? '/auth/login' : '/auth/register';
      const body = authMode === 'login' ? { email, password } : { email, password, fullName };
      const data = await apiRequest(path, { method: 'POST', body });
      setToken(data.accessToken);
      const profile = await apiRequest('/auth/me');
      setMe(profile);
      setPassword('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRegisterDev(e) {
    e.preventDefault();
    setError(''); setNotice('');
    try {
      await apiRequest('/developer/register', { method: 'POST', body: devForm });
      setNotice('Developer account registered! Complete verification and wait for admin review.');
      await loadSession();
      await loadPortalData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreateApp(e) {
    e.preventDefault();
    setError(''); setNotice('');
    try {
      const res = await apiRequest('/developer/apps', { method: 'POST', body: appForm });
      setNotice(`Created draft listing for ${res.app.name} (${res.app.package_name}). Upload a signed APK next.`);
      setUploadForm((u) => ({ ...u, appId: res.app.id }));
      setAssetForm((a) => ({ ...a, appId: res.app.id }));
      await loadPortalData();
      setTab('upload');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUploadPackage(e) {
    e.preventDefault();
    setError(''); setNotice(''); setLastScan(null);
    if (!uploadForm.file) { setError('Select an APK or AAB file first.'); return; }
    try {
      const fd = new FormData();
      fd.append('appId', uploadForm.appId);
      fd.append('versionName', uploadForm.versionName);
      fd.append('versionCode', uploadForm.versionCode);
      fd.append('minAndroidSdk', uploadForm.minAndroidSdk);
      fd.append('changelog', uploadForm.changelog);
      fd.append('artifactType', uploadForm.artifactType);
      fd.append('file', uploadForm.file);

      const res = await apiRequest('/developer/apps/upload', { method: 'POST', formData: fd });
      setLastScan({ ...res.securityScan, versionId: res.version.id, appId: uploadForm.appId });
      setNotice(`Uploaded v${res.version.version_name}. Security scan status: ${res.securityScan.overallStatus}.`);
      await loadPortalData();
    } catch (err) {
      setError(err.message);
      if (err.details) setLastScan({ ...err.details, rejected: true });
    }
  }

  async function handleSubmitForReview(appId, versionId) {
    setError(''); setNotice('');
    try {
      await apiRequest('/developer/apps/submit', { method: 'POST', body: { appId, versionId } });
      setNotice('Submitted to AEROVANT Admin Review Queue. App remains hidden from public search until approved and published.');
      await loadPortalData();
      setTab('submissions');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUploadAsset(e) {
    e.preventDefault();
    setError(''); setNotice('');
    if (!assetForm.file || !assetForm.appId) { setError('Select an app and image file.'); return; }
    try {
      const fd = new FormData();
      fd.append('appId', assetForm.appId);
      fd.append('assetType', assetForm.assetType);
      fd.append('file', assetForm.file);
      const res = await apiRequest('/developer/apps/assets', { method: 'POST', formData: fd });
      setNotice(`Uploaded ${res.assetType} asset successfully.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSubmitVerification(e) {
    e.preventDefault();
    setError(''); setNotice('');
    try {
      await apiRequest('/developer/verifications', { method: 'POST', body: verifForm });
      setNotice(`Verification evidence submitted for ${verifForm.verificationType}.`);
      await loadPortalData();
    } catch (err) {
      setError(err.message);
    }
  }

  function logout() {
    apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken('');
    setMe(null);
    setDashboard(null);
  }

  if (booting) return <div className="auth-wrap"><p>Loading Developer Portal…</p></div>;

  if (!me) {
    return (
      <div className="auth-wrap">
        <div className="glass-card auth-card">
          <div className="brand">
            <div className="brand-mark">A</div>
            <div className="brand-text">
              <strong>AEROVANT DEVELOPERS</strong>
              <span>Publish Real Android Apps</span>
            </div>
          </div>
          {error && <div className="banner-alert" role="alert">{error}</div>}
          <form onSubmit={handleAuth} className="form-grid">
            {authMode === 'register' && (
              <div className="field"><label>Full Name</label><input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
            )}
            <div className="field"><label>Email</label><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="field"><label>Password (8+ chars)</label><input className="input" type="password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <button className="btn btn-primary" type="submit">{authMode === 'login' ? 'Sign In' : 'Create Account'}</button>
            <button type="button" className="btn" onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}>
              {authMode === 'login' ? 'Need an account? Register' : 'Already have an account? Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!me.developerProfile) {
    return (
      <div className="auth-wrap">
        <div className="glass-card" style={{ width: 'min(620px, 100%)' }}>
          <h1 style={{ marginTop: 0 }}>Developer Registration</h1>
          <p style={{ color: 'var(--text-secondary)' }}>Only verified developers can publish real Android apps on AEROVANT Store.</p>
          {error && <div className="banner-alert" role="alert">{error}</div>}
          <form onSubmit={handleRegisterDev} className="form-grid">
            <div className="field"><label>Developer Name</label><input className="input" required value={devForm.developerName} onChange={(e) => setDevForm({ ...devForm, developerName: e.target.value })} /></div>
            <div className="field"><label>Account Type</label><select className="select" value={devForm.accountType} onChange={(e) => setDevForm({ ...devForm, accountType: e.target.value })}><option value="INDIVIDUAL">Individual</option><option value="ORGANIZATION">Organization</option></select></div>
            {devForm.accountType === 'ORGANIZATION' && (
              <div className="field"><label>Organization Name</label><input className="input" required value={devForm.organizationName} onChange={(e) => setDevForm({ ...devForm, organizationName: e.target.value })} /></div>
            )}
            <div className="field"><label>Support Email</label><input className="input" type="email" required value={devForm.supportEmail || me.user.email} onChange={(e) => setDevForm({ ...devForm, supportEmail: e.target.value })} /></div>
            <div className="field"><label>Phone Number</label><input className="input" value={devForm.phoneNumber} onChange={(e) => setDevForm({ ...devForm, phoneNumber: e.target.value })} /></div>
            <div className="field"><label>Website URL</label><input className="input" type="url" placeholder="https://..." value={devForm.websiteUrl} onChange={(e) => setDevForm({ ...devForm, websiteUrl: e.target.value })} /></div>
            <div className="field"><label>Bio</label><textarea className="textarea" rows={3} value={devForm.bio} onChange={(e) => setDevForm({ ...devForm, bio: e.target.value })} /></div>
            <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', fontSize: '0.88rem' }}>
              <input type="checkbox" required checked={devForm.agreementAccepted} onChange={(e) => setDevForm({ ...devForm, agreementAccepted: e.target.checked })} />
              I accept the AEROVANT Developer Distribution Agreement and confirm I own rights to all submitted APKs.
            </label>
            <div className="row-actions">
              <button className="btn btn-primary" type="submit">Register Developer Profile</button>
              <button className="btn" type="button" onClick={logout}>Sign Out</button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">A</div>
          <div className="brand-text">
            <strong>{dashboard?.developerProfile?.developer_name || 'Developer'}</strong>
            <span><span className={statusBadge(dashboard?.developerProfile?.verification_status)}>{dashboard?.developerProfile?.verification_status || 'PENDING'}</span></span>
          </div>
        </div>
        {[['dashboard', 'Dashboard'], ['create', 'New App Listing'], ['upload', 'Upload APK / AAB'], ['assets', 'Icons & Screenshots'], ['submissions', 'Submissions'], ['analytics', 'Analytics'], ['verify', 'Verification'], ['settings', 'Appearance']].map(([id, label]) => (
          <button key={id} type="button" className={`nav-btn ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
        <div style={{ marginTop: 'auto', paddingTop: '1rem' }}>
          <button type="button" className="nav-btn" onClick={logout}>Sign Out</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>AEROVANT Developer Portal</h1>
            <p>Upload limit: {formatBytes(dashboard?.uploadLimits?.maxApkSizeBytes || 524288000)} · Formats: {(dashboard?.uploadLimits?.allowedArtifactTypes || ['APK', 'AAB']).join(', ')}</p>
          </div>
          <button type="button" className="btn" onClick={loadPortalData}>Refresh</button>
        </header>

        {error && <div className="banner-alert" role="alert">{error}</div>}
        {notice && <div className="banner-alert banner-ok" role="status">{notice}</div>}

        {tab === 'dashboard' && dashboard && (
          <>
            <div className="kpi-grid">
              {[
                ['Total Apps', dashboard.stats.total_apps],
                ['Published', dashboard.stats.published_apps],
                ['Pending Review', dashboard.stats.pending_apps],
                ['Rejected', dashboard.stats.rejected_apps],
                ['Total Downloads', dashboard.stats.total_downloads],
              ].map(([l, v]) => (
                <div key={l} className="kpi-card"><div className="kpi-label">{l}</div><div className="kpi-val">{v}</div></div>
              ))}
            </div>
            <div className="glass-card">
              <div tabIndex={0} role="region" aria-label="Your apps" className="table-wrapper">
                <table>
                  <thead><tr><th>App</th><th>Category</th><th>Version</th><th>Downloads</th><th>Security</th><th>Status</th></tr></thead>
                  <tbody>
                    {dashboard.apps.length === 0 && <tr><td colSpan={6} className="empty-state">No apps yet. Create your first app listing.</td></tr>}
                    {dashboard.apps.map((a) => (
                      <tr key={a.id}>
                        <th>{a.name}<br /><span className="mono">{a.package_name}</span></th>
                        <td>{a.category_name}</td>
                        <td>{a.current_version_name || 'Draft'}</td>
                        <td>{a.download_count}</td>
                        <td><span className={statusBadge(a.security_status)}>{a.security_status}</span></td>
                        <td><span className={statusBadge(a.approval_status)}>{a.approval_status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'create' && (
          <form className="glass-card form-grid" style={{ maxWidth: 720 }} onSubmit={handleCreateApp}>
            <h2 style={{ margin: 0 }}>Create New App Listing</h2>
            <div className="field"><label>App Name</label><input className="input" required value={appForm.name} onChange={(e) => setAppForm({ ...appForm, name: e.target.value })} /></div>
            <div className="field"><label>Android Package Name</label><input className="input mono" required placeholder="com.company.appname" value={appForm.packageName} onChange={(e) => setAppForm({ ...appForm, packageName: e.target.value })} /></div>
            <div className="field"><label>Category</label><select className="select" required value={appForm.categoryId} onChange={(e) => setAppForm({ ...appForm, categoryId: e.target.value })}><option value="">Select category…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className="field"><label>Type</label><select className="select" value={appForm.appType} onChange={(e) => setAppForm({ ...appForm, appType: e.target.value })}><option value="APP">App</option><option value="GAME">Game</option></select></div>
            <div className="field"><label>Short Description</label><input className="input" maxLength={240} value={appForm.shortDescription} onChange={(e) => setAppForm({ ...appForm, shortDescription: e.target.value })} /></div>
            <div className="field"><label>Full Description (min 20 chars)</label><textarea className="textarea" rows={4} minLength={20} required value={appForm.description} onChange={(e) => setAppForm({ ...appForm, description: e.target.value })} /></div>
            <div className="field"><label>Privacy Policy URL</label><input className="input" type="url" required placeholder="https://..." value={appForm.privacyPolicyUrl} onChange={(e) => setAppForm({ ...appForm, privacyPolicyUrl: e.target.value })} /></div>
            <button className="btn btn-primary" type="submit">Create Draft Listing</button>
          </form>
        )}

        {tab === 'upload' && (
          <div className="form-grid" style={{ maxWidth: 760 }}>
            <form className="glass-card form-grid" onSubmit={handleUploadPackage}>
              <h2 style={{ margin: 0 }}>Upload Signed APK / AAB</h2>
              <div className="field"><label>Target App</label><select className="select" required value={uploadForm.appId} onChange={(e) => setUploadForm({ ...uploadForm, appId: e.target.value })}><option value="">Select app…</option>{(dashboard?.apps || []).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.package_name})</option>)}</select></div>
              <div className="field"><label>Artifact Format</label><select className="select" value={uploadForm.artifactType} onChange={(e) => setUploadForm({ ...uploadForm, artifactType: e.target.value })}><option value="APK">APK (Directly Installable)</option><option value="AAB">AAB (Requires Split Conversion)</option></select></div>
              <div className="field"><label>Version Name (extracted automatically for valid APKs)</label><input className="input" placeholder="1.0.0" value={uploadForm.versionName} onChange={(e) => setUploadForm({ ...uploadForm, versionName: e.target.value })} /></div>
              <div className="field"><label>Version Code</label><input className="input" type="number" min={1} placeholder="1" value={uploadForm.versionCode} onChange={(e) => setUploadForm({ ...uploadForm, versionCode: e.target.value })} /></div>
              <div className="field"><label>Changelog</label><textarea className="textarea" rows={3} value={uploadForm.changelog} onChange={(e) => setUploadForm({ ...uploadForm, changelog: e.target.value })} /></div>
              <div className="field"><label>Package File (.apk / .aab)</label><input className="input" type="file" accept=".apk,.aab" required onChange={(e) => setUploadForm({ ...uploadForm, file: e.target.files?.[0] || null })} /></div>
              <button className="btn btn-primary" type="submit">Upload &amp; Run Security Pipeline</button>
            </form>

            {lastScan && (
              <div className="glass-card">
                <h3 style={{ marginTop: 0 }}>Security Scan Report: <span className={statusBadge(lastScan.overallStatus)}>{lastScan.overallStatus}</span></h3>
                <p className="mono" style={{ wordBreak: 'break-all' }}>SHA-256: {lastScan.sha256 || lastScan.sha256Checksum}</p>
                {lastScan.signingCertSha256 && <p className="mono" style={{ wordBreak: 'break-all' }}>Signing Cert: {lastScan.signingCertSha256}</p>}
                <p>Malware Scanner: {lastScan.malwareScanner} — <strong>{lastScan.malwareStatus}</strong></p>
                <ul>
                  {(lastScan.findings || []).map((f, i) => <li key={i}><strong>[{f.severity}] {f.code}:</strong> {f.message}</li>)}
                </ul>
                {!lastScan.rejected && lastScan.versionId && (
                  <button type="button" className="btn btn-primary" onClick={() => handleSubmitForReview(lastScan.appId, lastScan.versionId)}>
                    Submit Version for Admin Review
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'assets' && (
          <form className="glass-card form-grid" style={{ maxWidth: 640 }} onSubmit={handleUploadAsset}>
            <h2 style={{ margin: 0 }}>Upload App Icon, Banner, or Screenshots</h2>
            <div className="field"><label>App</label><select className="select" required value={assetForm.appId} onChange={(e) => setAssetForm({ ...assetForm, appId: e.target.value })}><option value="">Select app…</option>{(dashboard?.apps || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
            <div className="field"><label>Asset Type</label><select className="select" value={assetForm.assetType} onChange={(e) => setAssetForm({ ...assetForm, assetType: e.target.value })}><option value="ICON">Icon</option><option value="BANNER">Banner</option><option value="SCREENSHOT">Screenshot</option></select></div>
            <div className="field"><label>Image (PNG / JPEG / WebP)</label><input className="input" type="file" accept="image/png,image/jpeg,image/webp" required onChange={(e) => setAssetForm({ ...assetForm, file: e.target.files?.[0] || null })} /></div>
            <button className="btn btn-primary" type="submit">Upload Asset</button>
          </form>
        )}

        {tab === 'submissions' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-label="Submissions" className="table-wrapper">
              <table>
                <thead><tr><th>App</th><th>Version</th><th>Type</th><th>Security</th><th>Status</th><th>Rejection Reason</th></tr></thead>
                <tbody>
                  {submissions.length === 0 && <tr><td colSpan={6} className="empty-state">No submissions yet.</td></tr>}
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <th>{s.app_name}</th>
                      <td>v{s.version_name} ({s.version_code})</td>
                      <td>{s.submission_type}</td>
                      <td><span className={statusBadge(s.security_status)}>{s.security_status}</span></td>
                      <td><span className={statusBadge(s.status)}>{s.status}</span></td>
                      <td>{s.rejection_reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'analytics' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-label="Download analytics" className="table-wrapper">
              <table>
                <thead><tr><th>App</th><th>Status</th><th>Total Downloads</th><th>Verified Checksums</th><th>Failed</th><th>Rating</th></tr></thead>
                <tbody>
                  {analytics.length === 0 && <tr><td colSpan={6} className="empty-state">No analytics data yet.</td></tr>}
                  {analytics.map((a) => (
                    <tr key={a.id}>
                      <th>{a.name}</th>
                      <td><span className={statusBadge(a.approval_status)}>{a.approval_status}</span></td>
                      <td>{a.download_count}</td>
                      <td>{a.verified_downloads}</td>
                      <td>{a.failed_downloads}</td>
                      <td>{Number(a.average_rating || 0).toFixed(2)} ({a.rating_count})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'verify' && (
          <div className="form-grid" style={{ maxWidth: 680 }}>
            <div className="glass-card">
              <h2 style={{ marginTop: 0 }}>Verification Checklist</h2>
              <ul>
                {(dashboard?.verifications || []).map((v) => (
                  <li key={v.id} style={{ marginBottom: '0.5rem' }}>
                    <strong>{v.verification_type}</strong>: <span className={statusBadge(v.status)}>{v.status}</span>
                  </li>
                ))}
              </ul>
            </div>
            <form className="glass-card form-grid" onSubmit={handleSubmitVerification}>
              <h3 style={{ margin: 0 }}>Submit Verification Reference</h3>
              <div className="field"><label>Type</label><select className="select" value={verifForm.verificationType} onChange={(e) => setVerifForm({ ...verifForm, verificationType: e.target.value })}><option value="PHONE">PHONE</option><option value="IDENTITY">IDENTITY</option><option value="OWNERSHIP">OWNERSHIP</option><option value="ORGANIZATION">ORGANIZATION</option></select></div>
              <div className="field"><label>Evidence / Reference URL or Document ID</label><input className="input" required value={verifForm.evidenceRef} onChange={(e) => setVerifForm({ ...verifForm, evidenceRef: e.target.value })} /></div>
              <button className="btn btn-primary" type="submit">Submit for Admin Review</button>
            </form>
          </div>
        )}

        {tab === 'settings' && (
          <div className="glass-card">
            <h2 style={{ marginTop: 0 }}>Appearance</h2>
            <div className="row-actions">
              {[['system', 'System'], ['light', 'Light Mode'], ['dark', 'Dark Mode (Obsidian)']].map(([v, l]) => (
                <button key={v} type="button" className={`btn ${themePref === v ? 'btn-primary' : ''}`} onClick={() => applyTheme(v)}>{l}</button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
