import React, { useEffect, useRef, useState } from 'react';
import { apiRequest, getToken, setToken } from './api.js';

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function statusBadge(status) {
  if (['PUBLISHED', 'VERIFIED', 'APPROVED', 'ACTIVE', 'CLEAN', 'PASSED', 'RESOLVED'].includes(status)) return 'badge badge-ok';
  if (['REJECTED', 'SUSPENDED', 'REMOVED', 'BLOCKED', 'MALICIOUS', 'FLAGGED'].includes(status)) return 'badge badge-bad';
  if (['SUBMITTED', 'UNDER_REVIEW', 'PENDING', 'PENDING_EXTERNAL_SCAN', 'OPEN', 'INVESTIGATING'].includes(status)) return 'badge badge-warn';
  return 'badge badge-info';
}

const SECTIONS = [
  ['overview', 'Overview'],
  ['submissions', 'App Submissions'],
  ['apps', 'All Apps'],
  ['developers', 'Developers'],
  ['users', 'Users'],
  ['reports', 'Reports & Reviews'],
  ['store', 'Store Management'],
  ['settings', 'Settings & Security'],
  ['audit', 'Audit Logs'],
];

export default function App() {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  const [section, setSection] = useState('overview');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');

  // Data states (loaded strictly from live backend API)
  const [overview, setOverview] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [apps, setApps] = useState([]);
  const [developers, setDevelopers] = useState([]);
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [settings, setSettings] = useState([]);
  const [audit, setAudit] = useState({ adminActions: [], auditLogs: [] });

  // Store management forms
  const [newCategory, setNewCategory] = useState({ slug: '', name: '', description: '', kind: 'APP' });
  const [newBanner, setNewBanner] = useState({ title: '', subtitle: '', appId: '' });
  const [broadcast, setBroadcast] = useState({ title: '', body: '' });

  // Native <dialog> inspector & destructive confirm
  const inspectDialogRef = useRef(null);
  const [inspectedSub, setInspectedSub] = useState(null);
  const [actionReason, setActionReason] = useState('');

  // Theme preference (System / Light / Dark)
  const [themePref, setThemePref] = useState(() => {
    try { return localStorage.getItem('color-scheme') || 'system'; } catch { return 'system'; }
  });

  function applyTheme(next) {
    setThemePref(next);
    const meta = document.querySelector('meta[name="color-scheme"]');
    try {
      if (next === 'system') {
        localStorage.removeItem('color-scheme');
        if (meta) meta.content = 'light dark';
      } else {
        localStorage.setItem('color-scheme', next);
        if (meta) meta.content = next;
      }
    } catch { /* ignore */ }
  }

  async function loadCurrentSession() {
    if (!getToken()) { setBooting(false); return; }
    try {
      const me = await apiRequest('/auth/me');
      if (!['ADMIN', 'SUPER_ADMIN', 'REVIEWER'].includes(me.user.role)) {
        setToken('');
        setError('This console requires an administrator account.');
      } else {
        setSession(me);
      }
    } catch {
      setToken('');
    } finally {
      setBooting(false);
    }
  }

  useEffect(() => { loadCurrentSession(); }, []);

  async function refreshAll() {
    if (!session) return;
    setError('');
    try {
      const [ov, subs, allApps, devs, usrs, reps, revs, sets, aud] = await Promise.all([
        apiRequest('/admin/dashboard'),
        apiRequest('/admin/submissions'),
        apiRequest('/admin/apps'),
        apiRequest('/admin/developers'),
        apiRequest('/admin/users'),
        apiRequest('/admin/reports'),
        apiRequest('/admin/reviews'),
        apiRequest('/admin/settings'),
        apiRequest('/admin/audit-logs'),
      ]);
      setOverview(ov.overview);
      setSubmissions(subs.submissions || []);
      setApps(allApps.apps || []);
      setDevelopers(devs.developers || []);
      setUsers(usrs.users || []);
      setReports(reps.reports || []);
      setReviews(revs.reviews || []);
      setSettings(sets.settings || []);
      setAudit(aud);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { if (session) refreshAll(); }, [session]);

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    try {
      const data = await apiRequest('/auth/login', { method: 'POST', body: { email, password, totpCode } });
      if (!['ADMIN', 'SUPER_ADMIN', 'REVIEWER'].includes(data.user.role)) {
        throw new Error('Administrator privileges are required to access this console.');
      }
      setToken(data.accessToken);
      setSession(data);
      setPassword('');
      setTotpCode('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleLogout() {
    try { await apiRequest('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setToken('');
    setSession(null);
  }

  async function runAction(fn, okMsg) {
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(okMsg);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    }
  }

  function openInspector(sub) {
    setInspectedSub(sub);
    setActionReason('');
    inspectDialogRef.current?.showModal();
  }

  function closeInspector() {
    inspectDialogRef.current?.close();
    if (inspectDialogRef.current) inspectDialogRef.current.returnValue = '';
  }

  if (booting) {
    return <div className="auth-wrap"><p>Loading AEROVANT Admin Console…</p></div>;
  }

  if (!session) {
    return (
      <div className="auth-wrap">
        <div className="glass-card auth-card">
          <div className="brand">
            <div className="brand-mark">A</div>
            <div className="brand-text">
              <strong>AEROVANT STORE</strong>
              <span>Admin Security Console · 2FA Required</span>
            </div>
          </div>
          {error && <div className="banner-alert" role="alert">{error}</div>}
          <form onSubmit={handleLogin} className="form-grid">
            <div className="field">
              <label htmlFor="admin-email">Admin Email</label>
              <input id="admin-email" className="input" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="admin-password">Password</label>
              <input id="admin-password" className="input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="admin-totp">2FA Authenticator Code (6 digits)</label>
              <input id="admin-totp" className="input mono" inputMode="numeric" pattern="\d{6}" maxLength={6} required placeholder="000000" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
            </div>
            <button className="btn btn-primary" type="submit">Sign in securely</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className="sidebar" aria-label="Admin Navigation">
        <div className="brand">
          <div className="brand-mark">A</div>
          <div className="brand-text">
            <strong>AEROVANT</strong>
            <span>{session.admin?.adminRole || session.user.role}</span>
          </div>
        </div>
        {SECTIONS.map(([id, label]) => (
          <button key={id} type="button" className={`nav-btn ${section === id ? 'active' : ''}`} onClick={() => setSection(id)}>
            {label}
          </button>
        ))}
        <div style={{ marginTop: 'auto', paddingTop: '1rem' }}>
          <button type="button" className="nav-btn" onClick={handleLogout}>Sign Out</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{SECTIONS.find(([id]) => id === section)?.[1]}</h1>
            <p>Signed in as {session.user.email} · Server-enforced approval pipeline active</p>
          </div>
          <button type="button" className="btn" onClick={refreshAll}>Refresh live data</button>
        </header>

        {error && <div className="banner-alert" role="alert">{error}</div>}
        {notice && <div className="banner-alert banner-ok" role="status">{notice}</div>}

        {section === 'overview' && overview && (
          <>
            <div className="kpi-grid">
              {[
                ['Total Users', overview.total_users],
                ['Developers', overview.total_developers],
                ['Registered Apps', overview.registered_apps],
                ['Pending Submissions', overview.pending_submissions],
                ['Published Apps', overview.published_apps],
                ['Rejected Apps', overview.rejected_apps],
                ['Suspended Apps', overview.suspended_apps],
                ['Total Downloads', overview.total_downloads],
                ['New Users (7d)', overview.new_registrations_7d],
                ['Open Reports', overview.open_reports],
                ['Storage Used', formatBytes(overview.storageUsageBytes)],
              ].map(([label, val]) => (
                <div key={label} className="kpi-card">
                  <div className="kpi-label">{label}</div>
                  <div className="kpi-val">{val}</div>
                </div>
              ))}
            </div>
            <div className="glass-card">
              <h2 style={{ marginTop: 0 }}>Mandatory Release Policy</h2>
              <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
                Every first release and version update requires a verified developer, real APK/AAB security inspection,
                manual admin approval, and an explicit publish action. Pending and rejected apps never appear in public search or downloads.
              </p>
            </div>
          </>
        )}

        {section === 'submissions' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-labelledby="sub-cap" className="table-wrapper">
              <table>
                <caption id="sub-cap">App Submission &amp; Security Review Queue</caption>
                <thead>
                  <tr>
                    <th>App</th>
                    <th>Developer</th>
                    <th>Version</th>
                    <th>Format</th>
                    <th>Security</th>
                    <th>Malware</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.length === 0 && (
                    <tr><td colSpan={8} className="empty-state">No app submissions in the queue yet.</td></tr>
                  )}
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <th>{s.app_name}<br /><span className="mono" style={{ color: 'var(--text-secondary)' }}>{s.package_name}</span></th>
                      <td>{s.developer_name}<br /><span className={statusBadge(s.developer_verification_status)}>{s.developer_verification_status}</span></td>
                      <td>v{s.version_name} ({s.version_code})</td>
                      <td>{s.artifact_type}</td>
                      <td><span className={statusBadge(s.security_status)}>{s.security_status}</span></td>
                      <td><span className={statusBadge(s.malware_status)}>{s.malware_status || 'PENDING'}</span></td>
                      <td><span className={statusBadge(s.status)}>{s.status}</span></td>
                      <td>
                        <div className="row-actions">
                          <button type="button" className="btn btn-sm" onClick={() => openInspector(s)}>Inspect</button>
                          {s.status === 'APPROVED' && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => runAction(() => apiRequest(`/admin/apps/${s.app_id}/publish`, { method: 'POST', body: { versionId: s.version_id } }), `Published ${s.app_name}`)}>Publish</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'apps' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-labelledby="apps-cap" className="table-wrapper">
              <table>
                <caption id="apps-cap">All Registered Apps</caption>
                <thead>
                  <tr>
                    <th>App</th>
                    <th>Category</th>
                    <th>Developer</th>
                    <th>Version</th>
                    <th>Downloads</th>
                    <th>Status</th>
                    <th>Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {apps.length === 0 && (
                    <tr><td colSpan={7} className="empty-state">No apps registered yet. Real developers can submit via the Developer Portal.</td></tr>
                  )}
                  {apps.map((a) => (
                    <tr key={a.id}>
                      <th>{a.name}<br /><span className="mono" style={{ color: 'var(--text-secondary)' }}>{a.package_name}</span></th>
                      <td>{a.category_name}</td>
                      <td>{a.developer_name}</td>
                      <td>{a.current_version_name ? `v${a.current_version_name}` : '—'}</td>
                      <td>{a.download_count}</td>
                      <td><span className={statusBadge(a.approval_status)}>{a.approval_status}</span></td>
                      <td>
                        <div className="row-actions">
                          {a.approval_status === 'PUBLISHED' && (
                            <>
                              <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest(`/admin/apps/${a.id}/visibility`, { method: 'PATCH', body: { isFeatured: !a.is_featured } }), 'Updated featured state')}>
                                {a.is_featured ? 'Unfeature' : 'Feature'}
                              </button>
                              <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest(`/admin/apps/${a.id}/visibility`, { method: 'PATCH', body: { isTrending: !a.is_trending } }), 'Updated trending state')}>
                                {a.is_trending ? 'Untrend' : 'Trend'}
                              </button>
                              <button type="button" className="btn btn-danger btn-sm" onClick={() => runAction(() => apiRequest(`/admin/apps/${a.id}/suspend`, { method: 'POST', body: { reason: 'Suspended by administrator' } }), `Suspended ${a.name}`)}>Suspend</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'developers' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-labelledby="dev-cap" className="table-wrapper">
              <table>
                <caption id="dev-cap">Registered Developer Accounts</caption>
                <thead>
                  <tr><th>Developer</th><th>Type</th><th>Support Email</th><th>Apps</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {developers.length === 0 && <tr><td colSpan={6} className="empty-state">No developer registrations yet.</td></tr>}
                  {developers.map((d) => (
                    <tr key={d.id}>
                      <th>{d.developer_name}</th>
                      <td>{d.account_type}</td>
                      <td>{d.support_email}</td>
                      <td>{d.app_count}</td>
                      <td><span className={statusBadge(d.verification_status)}>{d.verification_status}</span></td>
                      <td>
                        <div className="row-actions">
                          {d.verification_status !== 'VERIFIED' && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => runAction(() => apiRequest(`/admin/developers/${d.id}/verify`, { method: 'POST', body: { reason: 'Identity & ownership verified' } }), `Verified ${d.developer_name}`)}>Verify</button>
                          )}
                          {d.verification_status !== 'REJECTED' && (
                            <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest(`/admin/developers/${d.id}/reject`, { method: 'POST', body: { reason: 'Verification incomplete' } }), `Rejected ${d.developer_name}`)}>Reject</button>
                          )}
                          {d.verification_status !== 'SUSPENDED' && (
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => runAction(() => apiRequest(`/admin/developers/${d.id}/suspend`, { method: 'POST', body: { reason: 'Suspended by admin' } }), `Suspended ${d.developer_name}`)}>Suspend</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'users' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-labelledby="usr-cap" className="table-wrapper">
              <table>
                <caption id="usr-cap">Store Users</caption>
                <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Verified</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <th>{u.email}</th>
                      <td>{u.full_name}</td>
                      <td>{u.role}</td>
                      <td>{u.email_verified ? 'Yes' : 'No'}</td>
                      <td><span className={statusBadge(u.status)}>{u.status}</span></td>
                      <td>
                        {u.role !== 'SUPER_ADMIN' && (
                          <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest(`/admin/users/${u.id}/status`, { method: 'PATCH', body: { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' } }), 'Updated user status')}>
                            {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'reports' && (
          <div className="form-grid" style={{ gap: '1.5rem' }}>
            <div className="glass-card">
              <h2 style={{ marginTop: 0 }}>Reports &amp; Copyright Complaints</h2>
              <div tabIndex={0} role="region" aria-label="Reports table" className="table-wrapper">
                <table>
                  <thead><tr><th>Type</th><th>App</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {reports.length === 0 && <tr><td colSpan={5} className="empty-state">No open reports.</td></tr>}
                    {reports.map((r) => (
                      <tr key={r.id}>
                        <th>{r.target_type}</th>
                        <td>{r.app_name || '—'}</td>
                        <td>{r.reason}</td>
                        <td><span className={statusBadge(r.status)}>{r.status}</span></td>
                        <td>
                          {r.status !== 'RESOLVED' && (
                            <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest(`/admin/reports/${r.id}/resolve`, { method: 'POST', body: { status: 'RESOLVED', notes: 'Reviewed by admin' } }), 'Report resolved')}>Resolve</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="glass-card">
              <h2 style={{ marginTop: 0 }}>Review Moderation</h2>
              <div tabIndex={0} role="region" aria-label="Reviews moderation table" className="table-wrapper">
                <table>
                  <thead><tr><th>App</th><th>Author</th><th>Rating</th><th>Body</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {reviews.length === 0 && <tr><td colSpan={6} className="empty-state">No reviews submitted yet.</td></tr>}
                    {reviews.map((rv) => (
                      <tr key={rv.id}>
                        <th>{rv.app_name}</th>
                        <td>{rv.author_name}</td>
                        <td>{rv.rating}/5</td>
                        <td>{rv.body.slice(0, 60)}</td>
                        <td><span className={statusBadge(rv.moderation_status)}>{rv.moderation_status}</span></td>
                        <td>
                          <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest(`/admin/reviews/${rv.id}`, { method: 'PATCH', body: { moderationStatus: rv.moderation_status === 'HIDDEN' ? 'PUBLISHED' : 'HIDDEN' } }), 'Updated review moderation')}>
                            {rv.moderation_status === 'HIDDEN' ? 'Restore' : 'Hide'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {section === 'store' && (
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.25rem' }}>
            <form className="glass-card form-grid" onSubmit={(e) => { e.preventDefault(); runAction(() => apiRequest('/admin/categories', { method: 'POST', body: newCategory }), 'Category added').then(() => setNewCategory({ slug: '', name: '', description: '', kind: 'APP' })); }}>
              <h2 style={{ margin: 0 }}>Add Category</h2>
              <div className="field"><label>Slug</label><input className="input" required value={newCategory.slug} onChange={(e) => setNewCategory({ ...newCategory, slug: e.target.value })} /></div>
              <div className="field"><label>Name</label><input className="input" required value={newCategory.name} onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} /></div>
              <div className="field"><label>Kind</label><select className="select" value={newCategory.kind} onChange={(e) => setNewCategory({ ...newCategory, kind: e.target.value })}><option value="APP">APP</option><option value="GAME">GAME</option></select></div>
              <button className="btn btn-primary" type="submit">Create Category</button>
            </form>

            <form className="glass-card form-grid" onSubmit={(e) => { e.preventDefault(); runAction(() => apiRequest('/admin/banners', { method: 'POST', body: newBanner }), 'Banner published').then(() => setNewBanner({ title: '', subtitle: '', appId: '' })); }}>
              <h2 style={{ margin: 0 }}>Create Home Banner</h2>
              <div className="field"><label>Title</label><input className="input" required value={newBanner.title} onChange={(e) => setNewBanner({ ...newBanner, title: e.target.value })} /></div>
              <div className="field"><label>Subtitle</label><input className="input" value={newBanner.subtitle} onChange={(e) => setNewBanner({ ...newBanner, subtitle: e.target.value })} /></div>
              <div className="field"><label>Target App ID (optional)</label><input className="input mono" value={newBanner.appId} onChange={(e) => setNewBanner({ ...newBanner, appId: e.target.value })} /></div>
              <button className="btn btn-primary" type="submit">Save Banner</button>
            </form>

            <form className="glass-card form-grid" onSubmit={(e) => { e.preventDefault(); runAction(() => apiRequest('/admin/notifications', { method: 'POST', body: broadcast }), 'Notification sent').then(() => setBroadcast({ title: '', body: '' })); }}>
              <h2 style={{ margin: 0 }}>Broadcast Notification</h2>
              <div className="field"><label>Title</label><input className="input" required value={broadcast.title} onChange={(e) => setBroadcast({ ...broadcast, title: e.target.value })} /></div>
              <div className="field"><label>Message</label><textarea className="textarea" rows={3} required value={broadcast.body} onChange={(e) => setBroadcast({ ...broadcast, body: e.target.value })} /></div>
              <button className="btn btn-primary" type="submit">Send to Active Users</button>
            </form>
          </div>
        )}

        {section === 'settings' && (
          <div className="form-grid" style={{ gap: '1.25rem' }}>
            <div className="glass-card">
              <h2 style={{ marginTop: 0 }}>Appearance</h2>
              <div className="row-actions">
                {[['system', 'System'], ['light', 'Light Mode'], ['dark', 'Dark Mode (Obsidian)']].map(([val, label]) => (
                  <button key={val} type="button" className={`btn ${themePref === val ? 'btn-primary' : ''}`} onClick={() => applyTheme(val)}>{label}</button>
                ))}
              </div>
            </div>

            <div className="glass-card">
              <h2 style={{ marginTop: 0 }}>System Settings &amp; Security Policy</h2>
              <div tabIndex={0} role="region" aria-label="System settings" className="table-wrapper">
                <table>
                  <thead><tr><th>Key</th><th>Value</th><th>Description</th><th>Toggle</th></tr></thead>
                  <tbody>
                    {settings.map((st) => (
                      <tr key={st.setting_key}>
                        <th className="mono">{st.setting_key}</th>
                        <td className="mono">{JSON.stringify(st.setting_value)}</td>
                        <td style={{ whiteSpace: 'normal' }}>{st.description}</td>
                        <td>
                          {typeof st.setting_value === 'boolean' && (
                            <button type="button" className="btn btn-sm" onClick={() => runAction(() => apiRequest('/admin/settings', { method: 'PATCH', body: { key: st.setting_key, value: !st.setting_value } }), `Updated ${st.setting_key}`)}>
                              Set {String(!st.setting_value)}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {section === 'audit' && (
          <div className="glass-card">
            <div tabIndex={0} role="region" aria-labelledby="aud-cap" className="table-wrapper">
              <table>
                <caption id="aud-cap">Admin Action History (Immutable Audit Trail)</caption>
                <thead><tr><th>Time</th><th>Admin</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
                <tbody>
                  {audit.adminActions.length === 0 && <tr><td colSpan={5} className="empty-state">No admin actions recorded yet.</td></tr>}
                  {audit.adminActions.map((aa) => (
                    <tr key={aa.id}>
                      <th className="mono">{aa.created_at}</th>
                      <td>{aa.admin_email}</td>
                      <td>{aa.action_type}</td>
                      <td className="mono">{aa.target_type}:{String(aa.target_id).slice(0, 8)}</td>
                      <td>{aa.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      <dialog ref={inspectDialogRef} aria-labelledby="inspect-title" onClose={() => { if (inspectDialogRef.current) inspectDialogRef.current.returnValue = ''; }}>
        {inspectedSub && (
          <div className="form-grid">
            <h1 id="inspect-title" style={{ margin: 0, fontSize: '1.25rem' }}>
              Inspect: {inspectedSub.app_name} v{inspectedSub.version_name}
            </h1>
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
              Package: <span className="mono">{inspectedSub.package_name}</span> · Size: {formatBytes(inspectedSub.file_size_bytes)} · Min SDK: {inspectedSub.min_android_sdk}
            </p>
            <div className="glass-card" style={{ padding: '0.9rem' }}>
              <div><strong>SHA-256:</strong> <span className="mono" style={{ wordBreak: 'break-all' }}>{inspectedSub.sha256_checksum}</span></div>
              <div><strong>Signing Cert:</strong> <span className="mono" style={{ wordBreak: 'break-all' }}>{inspectedSub.signing_cert_sha256 || 'Not extracted'}</span></div>
              <div><strong>Malware Scanner:</strong> {inspectedSub.malware_scanner || 'NONE_CONFIGURED'} ({inspectedSub.malware_status})</div>
              <div><strong>Suspicious Permissions:</strong> {inspectedSub.suspicious_permissions?.length ? inspectedSub.suspicious_permissions.join(', ') : 'None flagged'}</div>
              <div><strong>Findings:</strong>
                <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem' }}>
                  {(inspectedSub.findings || []).map((f, i) => (
                    <li key={i}><strong>[{f.severity}] {f.code}:</strong> {f.message}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="field">
              <label htmlFor="review-reason">Reviewer Notes / Rejection Reason</label>
              <textarea id="review-reason" className="textarea" rows={2} value={actionReason} onChange={(e) => setActionReason(e.target.value)} placeholder="Document your review decision..." />
            </div>
            <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" autoFocus onClick={closeInspector}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={() => runAction(() => apiRequest(`/admin/apps/${inspectedSub.app_id}/reject`, { method: 'POST', body: { submissionId: inspectedSub.id, reason: actionReason || 'Did not pass review criteria' } }), 'Submission rejected').then(closeInspector)}>Reject</button>
              <button type="button" className="btn btn-primary" onClick={() => runAction(() => apiRequest(`/admin/apps/${inspectedSub.app_id}/approve`, { method: 'POST', body: { submissionId: inspectedSub.id, notes: actionReason } }), 'Submission approved — ready to publish').then(closeInspector)}>Approve</button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
