package com.easycode.graft

import android.os.Bundle
import android.content.res.Configuration
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    protectWorkspace(window)
    enterFullscreen(window)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    window.decorView.post {
      if (!isFinishing && !isDestroyed) {
        enterFullscreen(window)
        window.decorView.requestApplyInsets()
      }
    }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    // Re-enter after returning from a picker or switching apps. A transient
    // edge swipe can still reveal system navigation while we retain focus.
    if (hasFocus) enterFullscreen(window)
  }
}
