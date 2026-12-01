package co.appbus.bus.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.appbus.bus.R
import co.appbus.bus.appViewModel
import co.appbus.bus.domain.QrRejection
import co.appbus.bus.domain.ScanOutcome
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/** Verde y rojo con contraste suficiente para texto blanco grande (WCAG AA). */
private val ValidGreen = Color(0xFF15803D)
private val InvalidRed = Color(0xFFB91C1C)

@Composable
fun ScanScreen(onBack: () -> Unit) {
    val vm = appViewModel { c, _ -> ScanViewModel(c) }
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var granted by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
    val feedback = remember { ScanFeedback(context) }
    DisposableEffect(Unit) { onDispose { feedback.release() } }
    KeepScreenOn()

    LaunchedEffect(state.result) {
        when (state.result) {
            ScanOutcome.Accepted -> feedback.valid()
            is ScanOutcome.Rejected -> feedback.invalid()
            null -> Unit
        }
    }

    Box(Modifier.fillMaxSize()) {
        if (granted) {
            CameraPreview(onCode = vm::onCode, modifier = Modifier.fillMaxSize())
        } else {
            Column(
                Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(stringResource(R.string.perm_camera_title), style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.perm_camera_body), style = MaterialTheme.typography.bodyMedium)
                Button(onClick = { cameraLauncher.launch(Manifest.permission.CAMERA) }) {
                    Text(stringResource(R.string.perm_continue))
                }
            }
        }

        Row(
            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface.copy(alpha = 0.85f)).padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.back))
            }
            Text(
                if (state.tripId == null) stringResource(R.string.scan_no_trip) else stringResource(R.string.scan_hint),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.semantics { heading() },
            )
        }

        state.result?.let { ResultOverlay(it) }
    }
}

/** Pantalla completa solo verde o roja, con icono y texto (no depende solo del color). Sin datos del estudiante. */
@Composable
private fun ResultOverlay(result: ScanOutcome) {
    val valid = result == ScanOutcome.Accepted
    val title = stringResource(if (valid) R.string.scan_valid else R.string.scan_invalid)
    val reason = (result as? ScanOutcome.Rejected)?.reason?.let { stringResource(it.textRes()) }
    Column(
        Modifier
            .fillMaxSize()
            .background(if (valid) ValidGreen else InvalidRed)
            .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Assertive }
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            if (valid) Icons.Filled.CheckCircle else Icons.Filled.Cancel,
            contentDescription = null,
            tint = Color.White,
            modifier = Modifier.size(160.dp),
        )
        Text(title, color = Color.White, style = MaterialTheme.typography.displayMedium, fontWeight = FontWeight.Bold)
        if (reason != null) Text(reason, color = Color.White, style = MaterialTheme.typography.titleLarge)
    }
}

fun QrRejection.textRes(): Int = when (this) {
    QrRejection.NO_TRIP -> R.string.reject_no_trip
    QrRejection.NO_KEYS -> R.string.reject_no_keys
    QrRejection.FORMAT -> R.string.reject_format
    QrRejection.UNKNOWN_KEY, QrRejection.SIGNATURE -> R.string.reject_signature
    QrRejection.EXPIRED -> R.string.reject_expired
    QrRejection.REPLAY -> R.string.reject_replay
    QrRejection.ALREADY_BOARDED -> R.string.reject_already_boarded
}

@Composable
private fun KeepScreenOn() {
    val activity = LocalActivity.current
    DisposableEffect(activity) {
        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose { activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
}

@Composable
private fun CameraPreview(onCode: (String) -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val previewView = remember { PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER } }
    val description = stringResource(R.string.scan_camera_description)

    DisposableEffect(lifecycleOwner) {
        val providerFuture = ProcessCameraProvider.getInstance(context)
        providerFuture.addListener({
            val provider = providerFuture.get()
            val preview = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
            val analysis = ImageAnalysis.Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
                .also { it.setAnalyzer(executor, QrAnalyzer { text -> previewView.post { onCode(text) } }) }
            runCatching {
                provider.unbindAll()
                provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            }
        }, ContextCompat.getMainExecutor(context))
        onDispose {
            runCatching { providerFuture.get().unbindAll() }
            executor.shutdown()
        }
    }
    AndroidView(factory = { previewView.apply { contentDescription = description } }, modifier = modifier)
}

/** Lee códigos QR con ZXing (Apache-2.0) sobre la luminancia (plano Y) de cada fotograma. */
private class QrAnalyzer(private val onText: (String) -> Unit) : ImageAnalysis.Analyzer {
    private val reader = MultiFormatReader().apply {
        setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE), DecodeHintType.TRY_HARDER to true))
    }

    override fun analyze(image: ImageProxy) {
        try {
            val plane = image.planes[0]
            val rowStride = plane.rowStride
            val buffer = plane.buffer.apply { rewind() }
            val data = ByteArray(rowStride * image.height)
            buffer.get(data, 0, minOf(buffer.remaining(), data.size))
            val source = PlanarYUVLuminanceSource(data, rowStride, image.height, 0, 0, image.width, image.height, false)
            val result = reader.decodeWithState(BinaryBitmap(HybridBinarizer(source)))
            onText(result.text)
        } catch (_: NotFoundException) {
            // Sin QR en este fotograma.
        } catch (_: ReaderException) {
            // QR ilegible; se intenta con el siguiente fotograma.
        } finally {
            reader.reset()
            image.close()
        }
    }
}

/** Sonido y vibración distintos para válido y no válido, para no depender de mirar la pantalla. */
private class ScanFeedback(context: Context) {
    private val tone = runCatching { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90) }.getOrNull()
    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

    fun valid() {
        tone?.startTone(ToneGenerator.TONE_PROP_ACK, 200)
        vibrate(longArrayOf(0, 80))
    }

    fun invalid() {
        tone?.startTone(ToneGenerator.TONE_SUP_ERROR, 600)
        vibrate(longArrayOf(0, 250, 120, 250))
    }

    private fun vibrate(pattern: LongArray) {
        val v = vibrator?.takeIf { it.hasVibrator() } ?: return
        v.vibrate(VibrationEffect.createWaveform(pattern, -1))
    }

    fun release() {
        tone?.release()
    }
}
