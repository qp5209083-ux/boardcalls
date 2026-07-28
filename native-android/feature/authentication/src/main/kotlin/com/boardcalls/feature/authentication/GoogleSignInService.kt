package com.boardcalls.feature.authentication

import android.app.Activity
import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException

class GoogleSignInService(private val context: Context) {
    private val credentialManager = CredentialManager.create(context)

    @Suppress("SwallowedException")
    suspend fun requestIdToken(serverClientId: String): Result<String> {
        val activity = context as? Activity
        if (activity == null) {
            return Result.failure(IllegalStateException("GoogleSignInService requires an Activity context"))
        }
        return try {
            val googleIdOption = GetGoogleIdOption.Builder()
                .setServerClientId(serverClientId)
                .setFilterByAuthorizedAccounts(false)
                .build()
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build()
            val result = credentialManager.getCredential(activity, request)
            val credential = GoogleIdTokenCredential.createFrom(result.credential.data)
            Result.success(credential.idToken)
        } catch (_: NoCredentialException) {
            Result.failure(GoogleSignInException("No Google account available"))
        } catch (error: GetCredentialException) {
            val message = when (error.type) {
                "androidx.credentials.TYPE_USER_CANCELED" -> "Sign-in cancelled"
                else -> "Sign-in failed: ${error.message ?: error.type ?: "unknown error"}"
            }
            Result.failure(GoogleSignInException(message))
        } catch (error: GoogleIdTokenParsingException) {
            Result.failure(GoogleSignInException("Invalid credential response"))
        }
    }
}

class GoogleSignInException(message: String) : Exception(message)
