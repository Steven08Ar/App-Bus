pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "AppBus"

// core: código compartido por las dos apps (API, sesión, tiempo real y cálculos de la ruta).
include(":core")
// core-map: mapa MapLibre compartido; solo lo usan las apps que muestran mapa.
include(":core-map")
// app-usuario: app de estudiantes y comunidad universitaria.
include(":app-usuario")
// app-bus: app del conductor (perfil BUS).
include(":app-bus")
