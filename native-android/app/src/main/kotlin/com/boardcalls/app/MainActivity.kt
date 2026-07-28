package com.boardcalls.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val requestedRoute = if (BuildConfig.DEBUG) intent.getStringExtra(EXTRA_DESTINATION) else null
        val container = (application as BoardCallsApplication).container
        setContent {
            BoardCallsTheme {
                BoardCallsApp(container = container, initialRoute = requestedRoute)
            }
        }
    }

    companion object {
        const val EXTRA_DESTINATION = "destination"
    }
}
