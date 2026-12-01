plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Direcciones del backend y del mapa en debug (se pueden cambiar con -Pappbus.api y -Pappbus.mapas).
val debugApi = providers.gradleProperty("appbus.api").getOrElse("http://10.0.2.2:3002")
val debugMapas = providers.gradleProperty("appbus.mapas").getOrElse("http://10.0.2.2:8080")

android {
    namespace = "co.appbus.usuario"
    compileSdk = 36

    defaultConfig {
        applicationId = "co.appbus.usuario"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"

        // Versión de la política de privacidad que muestra esta app (debe coincidir con
        // PRIVACY_POLICY_VERSION del backend; si no coincide, el registro responde 400).
        buildConfigField("String", "PRIVACY_POLICY_VERSION", "\"0.1.0-borrador\"")
        buildConfigField("int", "TELEMETRY_STALE_SECONDS", "120")
    }

    buildTypes {
        debug {
            // 10.0.2.2 es el equipo anfitrión visto desde el emulador de Android. En un celular por USB:
            // ./gradlew assembleDebug -Pappbus.api=http://localhost:3000 -Pappbus.mapas=http://localhost:8080
            // junto con adb reverse de esos puertos.
            buildConfigField("String", "API_BASE_URL", "\"$debugApi\"")
            buildConfigField("String", "MAP_STYLE_URL_CLARO", "\"$debugMapas/estilos/claro.json\"")
            buildConfigField("String", "MAP_STYLE_URL_OSCURO", "\"$debugMapas/estilos/oscuro.json\"")
            // Mapa propio servido por 04_Codigo_Fuente/mapas (npm run servir). Si no responde,
            // la app usa un fondo neutro sin teselas de terceros.
            buildConfigField("boolean", "MAP_STYLE_ENABLED", "true")
        }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Se definen al publicar; release solo admite HTTPS.
            buildConfigField("String", "API_BASE_URL", "\"https://api.appbus.invalid\"")
            buildConfigField("String", "MAP_STYLE_URL_CLARO", "\"https://mapas.appbus.invalid/estilos/claro.json\"")
            buildConfigField("String", "MAP_STYLE_URL_OSCURO", "\"https://mapas.appbus.invalid/estilos/oscuro.json\"")
            buildConfigField("boolean", "MAP_STYLE_ENABLED", "true")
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
    implementation(project(":core-map"))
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
    implementation(libs.zxing.core)
    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
