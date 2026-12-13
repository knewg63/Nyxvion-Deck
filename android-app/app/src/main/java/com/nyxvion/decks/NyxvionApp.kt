package com.nyxvion.decks

import android.app.Application
import com.nyxvion.decks.core.haptics.HapticController
import com.nyxvion.decks.core.storage.SessionStore
import com.nyxvion.decks.data.files.FileTransferManager
import com.nyxvion.decks.data.network.ControlSocketClient
import com.nyxvion.decks.data.network.NyxApiClient
import com.nyxvion.decks.data.network.ScreenSocketClient

class NyxvionApp : Application() {
    lateinit var sessionStore: SessionStore
        private set
    lateinit var haptics: HapticController
        private set
    lateinit var apiClient: NyxApiClient
        private set
    lateinit var controlSocket: ControlSocketClient
        private set
    lateinit var screenSocket: ScreenSocketClient
        private set
    lateinit var fileTransferManager: FileTransferManager
        private set

    override fun onCreate() {
        super.onCreate()
        sessionStore = SessionStore(this)
        haptics = HapticController(this)
        val okHttp = NyxApiClient.defaultOkHttpClient()
        apiClient = NyxApiClient(okHttp)
        controlSocket = ControlSocketClient(okHttp)
        screenSocket = ScreenSocketClient(okHttp)
        fileTransferManager = FileTransferManager(this, controlSocket)
    }
}
