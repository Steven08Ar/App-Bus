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

// core: código compartido por las dos apps (API, sesión, tiempo real, mapa).
include(":core")
// app-usuario: app de estudiantes y comunidad universitaria.
include(":app-usuario")
// app-bus (app del conductor) se añadirá aquí en una próxima entrega.
