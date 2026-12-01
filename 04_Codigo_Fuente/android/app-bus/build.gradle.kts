plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Dirección del backend en debug (se puede cambiar con -Pappbus.api).
val debugApi = providers.gradleProperty("appbus.api").getOrElse("http://10.0.2.2:3002")

android {
    namespace = "co.appbus.bus"
    compileSdk = 36

    defaultConfig {
        applicationId = "co.appbus.conductor"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"

        // Versión del consentimiento BUS_LOCATION que acepta el conductor. Debe coincidir con
        // BUS_LOCATION_CONSENT_VERSION del backend o, si está vacía, con PRIVACY_POLICY_VERSION;
        // si no coincide, iniciar viaje responde 403.
        buildConfigField("String", "BUS_LOCATION_CONSENT_VERSION", "\"0.1.0-borrador\"")
        // Cada cuánto se toma y se envía la posición durante el viaje.
        buildConfigField("long", "LOCATION_INTERVAL_MS", "5000L")
        buildConfigField("long", "SYNC_INTERVAL_MS", "5000L")
        // Claves del QR: se renuevan cada hora con conexión.
        buildConfigField("long", "KEYS_REFRESH_MS", "3600000L")
    }

    buildTypes {
        debug {
            // 10.0.2.2 es el equipo anfitrión visto desde el emulador de Android. En un celular por USB:
            // ./gradlew assembleDebug -Pappbus.api=http://localhost:3000 junto con adb reverse de ese puerto.
            buildConfigField("String", "API_BASE_URL", "\"$debugApi\"")
        }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Se define al publicar; release solo admite HTTPS.
            buildConfigField("String", "API_BASE_URL", "\"https://api.appbus.invalid\"")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    sourceSets {
        getByName("main").assets.srcDir(layout.buildDirectory.dir("generated/legal"))
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

// Los textos legales se toman de 08_Legal (única fuente) y se empaquetan como assets.
val copiarTextosLegales by tasks.registering(Copy::class) {
    from(rootProject.file("../../08_Legal")) {
        include("POLITICA_PRIVACIDAD.md", "AUTORIZACION_TRATAMIENTO_DATOS.md")
    }
    into(layout.buildDirectory.dir("generated/legal/legal"))
}
tasks.named("preBuild") { dependsOn(copiarTextosLegales) }

dependencies {
    implementation(project(":core"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.zxing.core)
    implementation(libs.bouncycastle.bcprov)
    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
