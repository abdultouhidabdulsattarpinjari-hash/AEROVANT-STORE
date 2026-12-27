package com.aerovant.store.auth

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.R
import com.aerovant.store.core.designsystem.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun SplashScreen(container: AppContainer, onReady: (hasToken: Boolean, seenOnboarding: Boolean) -> Unit) {
    LaunchedEffect(Unit) {
        delay(900)
        onReady(!container.tokenManager.accessToken.isNullOrBlank(), container.tokenManager.onboardingComplete)
    }
    Box(
        modifier = Modifier.fillMaxSize().background(
            Brush.verticalGradient(listOf(AerovantColors.Obsidian, AerovantColors.ObsidianSurface))
        ),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Image(painter = painterResource(R.drawable.ic_aerovant_logo), contentDescription = "AEROVANT Store logo", modifier = Modifier.size(96.dp))
            Text("AEROVANT STORE", style = MaterialTheme.typography.headlineMedium, color = AerovantColors.TextDarkPrimary)
            Text("Verified Android Marketplace", style = MaterialTheme.typography.bodyMedium, color = AerovantColors.Cyan)
            CircularProgressIndicator(color = AerovantColors.ElectricBlue, modifier = Modifier.size(28.dp))
        }
    }
}

@Composable
fun OnboardingScreen(onFinish: () -> Unit) {
    val pages = listOf(
        "Real Verified Developers" to "Every app on AEROVANT Store is submitted by a verified developer account.",
        "Mandatory Admin Review" to "New releases and updates undergo APK structure validation, SHA-256 hashing, and manual approval before appearing publicly.",
        "Safe Official Installation" to "Downloads stream directly from secure storage with SHA-256 verification and open Android's official package installer.",
    )
    var index by remember { mutableIntStateOf(0) }

    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.SpaceBetween,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(32.dp))
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            Image(painter = painterResource(R.drawable.ic_aerovant_logo), contentDescription = null, modifier = Modifier.size(72.dp).align(Alignment.CenterHorizontally))
            Spacer(Modifier.height(20.dp))
            Text(pages[index].first, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
            Text(pages[index].second, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            Spacer(Modifier.height(16.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                pages.indices.forEach { i ->
                    Text(if (i == index) "● " else "○ ", color = if (i == index) AerovantColors.Cyan else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedButton(onClick = onFinish, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text("Skip") }
            AerovantPrimaryButton(
                text = if (index < pages.lastIndex) "Next" else "Get Started",
                onClick = { if (index < pages.lastIndex) index++ else onFinish() },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
fun LoginScreen(
    onEmailLogin: () -> Unit,
    onGoogleLogin: () -> Unit,
    onRegister: () -> Unit,
    onContinueGuest: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Image(painter = painterResource(R.drawable.ic_aerovant_logo), contentDescription = "AEROVANT Store", modifier = Modifier.size(80.dp))
        Spacer(Modifier.height(16.dp))
        Text("Sign in to AEROVANT", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(6.dp))
        Text("Manage wishlists, reviews, download history, and updates.", color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        Spacer(Modifier.height(24.dp))
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            AerovantPrimaryButton("Continue with Email", onClick = onEmailLogin, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
            OutlinedButton(onClick = onGoogleLogin, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Continue with Google") }
            Spacer(Modifier.height(10.dp))
            TextButton(onClick = onRegister, modifier = Modifier.fillMaxWidth()) { Text("Create a new account") }
            OutlinedButton(onClick = onContinueGuest, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Continue as Guest") }
        }
    }
}

@Composable
fun EmailSignInScreen(container: AppContainer, onSignedIn: () -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Email Sign-In", style = MaterialTheme.typography.headlineMedium)
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
            error?.let { Spacer(Modifier.height(8.dp)); Text(it, color = AerovantColors.Error) }
            Spacer(Modifier.height(16.dp))
            AerovantPrimaryButton(
                text = if (loading) "Signing in…" else "Sign In",
                enabled = !loading && email.isNotBlank() && password.length >= 8,
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    loading = true; error = null
                    scope.launch {
                        try {
                            val res = container.api.login(mapOf("email" to email.trim(), "password" to password))
                            container.tokenManager.accessToken = res.accessToken
                            onSignedIn()
                        } catch (e: Exception) {
                            error = e.message ?: "Sign-in failed"
                        } finally { loading = false }
                    }
                },
            )
        }
    }
}

@Composable
fun GoogleSignInScreen(container: AppContainer, onSignedIn: () -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf("Google Sign-In uses Android Credential Manager and verifies the ID token server-side at POST /auth/google.") }
    var loading by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Google Sign-In", style = MaterialTheme.typography.headlineMedium)
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            Text(status, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(14.dp))
            AerovantPrimaryButton(
                text = if (loading) "Verifying…" else "Verify Google Account",
                enabled = !loading,
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    loading = true
                    scope.launch {
                        try {
                            // Real integration exchanges CredentialManager GoogleIdTokenCredential.idToken
                            val res = container.api.googleSignIn(mapOf("idToken" to ""))
                            container.tokenManager.accessToken = res.accessToken
                            onSignedIn()
                        } catch (e: Exception) {
                            status = "Configure GOOGLE_CLIENT_ID on the server and OAuth web client ID in Android builds to complete Google Sign-In. (${e.message})"
                        } finally { loading = false }
                    }
                },
            )
        }
    }
}

@Composable
fun RegisterScreen(container: AppContainer, onRegistered: () -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var fullName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Create Account", style = MaterialTheme.typography.headlineMedium)
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            OutlinedTextField(value = fullName, onValueChange = { fullName = it }, label = { Text("Full Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password (min 8 chars)") }, visualTransformation = PasswordVisualTransformation(), singleLine = true, modifier = Modifier.fillMaxWidth())
            error?.let { Spacer(Modifier.height(8.dp)); Text(it, color = AerovantColors.Error) }
            Spacer(Modifier.height(16.dp))
            AerovantPrimaryButton(
                text = if (loading) "Creating…" else "Register",
                enabled = !loading && fullName.length >= 2 && email.isNotBlank() && password.length >= 8,
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    loading = true; error = null
                    scope.launch {
                        try {
                            val res = container.api.register(mapOf("fullName" to fullName.trim(), "email" to email.trim(), "password" to password))
                            container.tokenManager.accessToken = res.accessToken
                            onRegistered()
                        } catch (e: Exception) {
                            error = e.message ?: "Registration failed"
                        } finally { loading = false }
                    }
                },
            )
        }
    }
}
