package com.purescan.foods

import android.os.Build
import android.os.Bundle
import android.util.Log
import java.lang.ref.WeakReference

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper
import expo.modules.splashscreen.SplashScreenManager

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Açılış ekranını kurar (Theme.App.SplashScreen -> AppTheme). JS hideAsync çağırana kadar ekranda kalır.
    SplashScreenManager.registerOnActivity(this)
    // Önceki etkinlik hâlâ yok edilmediyse (görev temizlenerek yeniden başlatma) React'e şimdi bildirilir.
    liveActivity?.get()?.let { previous -> if (previous !== this) previous.releaseHost() }
    liveActivity = WeakReference(this)
    super.onCreate(null)
  }

  override fun onDestroy() {
    releaseHost()
    if (liveActivity?.get() === this) liveActivity = null
    super.onDestroy()
  }

  /**
   * Etkinliğin yok edildiğini React'e HEMEN bildirir.
   *
   * Neden: Expo'nun etkinlik sarmalayıcısı onDestroy'u ana kuyruğa erteliyor, onResume'u ise hemen çalıştırıyor.
   * Etkinlik yerinde yeniden oluşunca (yazı boyutu, ekran boyutu, katlanır ekran, bölünmüş ekran) ya da görev
   * temizlenerek yeniden başlatılınca yeni etkinlik önce "devam etti" der, eskisinin "yok edildi" bildirimi
   * sonradan gelir. React bu geç bildirimi "bu benim etkinliğim değil" diye yok sayar. Expo da pencere açıcılarını
   * (galeri, kamera, kırpma) yeni etkinliğe yeniden kaydetmez; eski kayıtlar ise eski etkinlikle silinmiştir.
   * Sonuç: uygulama kapatılana kadar galeri açılmaz ("Attempting to launch an unregistered ActivityResultLauncher").
   *
   * Bildirim eski etkinlik hâlâ React'in geçerli etkinliğiyken yapılınca Expo yeniden kaydı kendisi yapar.
   * Sarmalayıcının sonradan gelen bildirimi React tarafında etkisizdir (geçerli etkinlik artık bu değil).
   */
  private fun releaseHost() {
    if (hostReleased) return
    hostReleased = true
    try {
      reactHost?.onHostDestroy(this)
    } catch (e: Exception) {
      Log.w("MainActivity", "React'e yok etme bildirimi yapılamadı", e)
    }
  }

  private var hostReleased = false

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }

  companion object {
    /** Yok edilmemiş son etkinlik: yenisi oluşurken eskisinin bildirimini öne almak için tutulur. */
    private var liveActivity: WeakReference<MainActivity>? = null
  }
}
