package com.boardcalls.app

import android.app.Application

class BoardCallsApplication : Application() {
    val container: AppContainer by lazy { AppContainer(this) }
}
