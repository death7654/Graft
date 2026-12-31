package com.easycode.graft

import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowInsetsController

@Suppress("DEPRECATION")
internal fun enterFullscreen(window: Window) {
  if (Build.VERSION.SDK_INT >= 29) {
    window.isNavigationBarContrastEnforced = false
  }
  if (Build.VERSION.SDK_INT >= 30) {
    window.setDecorFitsSystemWindows(false)
    window.insetsController?.apply {
      systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      hide(WindowInsets.Type.systemBars())
    }
  } else {
    window.decorView.systemUiVisibility = window.decorView.systemUiVisibility or
      View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or
      View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
      View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
  }
}

// Keep the WebView inside the usable region, including dialogs and Blockly
// widgets mounted outside the React root. Leave transient bars as overlays.
internal fun protectWorkspace(window: Window) {
  val content = window.decorView.findViewById<View>(android.R.id.content) ?: return
  if (Build.VERSION.SDK_INT >= 30) {
    content.setOnApplyWindowInsetsListener { view, insets ->
      // The home gesture region persists even with navigation hidden. Draw
      // through it and reserve space only for actual content obstructions.
      val safe = insets.getInsets(WindowInsets.Type.displayCutout() or
        WindowInsets.Type.ime() or WindowInsets.Type.captionBar())
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      // The parent already sized the WebView. Do not let its CSS safe area
      // reserve the navigation strip again when the system bars slide in.
      WindowInsets.CONSUMED
    }
    content.requestApplyInsets()
  }
}
