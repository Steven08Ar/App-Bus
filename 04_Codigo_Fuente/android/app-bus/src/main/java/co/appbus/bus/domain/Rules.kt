package co.appbus.bus.domain

import co.appbus.core.api.Consent

object ConsentRules {
    const val BUS_LOCATION = "BUS_LOCATION"

    /** El conductor necesita el consentimiento BUS_LOCATION vigente y de la versión que exige el backend. */
    fun hasBusLocation(items: List<Consent>, version: String): Boolean =
        items.any { it.consentType == BUS_LOCATION && it.version == version && it.revokedAt == null }
}

object Validation {
    private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
    fun email(value: String) = value.trim().length <= 254 && EMAIL.matches(value.trim())
    fun password(value: String) = value.isNotEmpty()
}

/**
 * Evita leer el mismo QR varias veces seguidas mientras el estudiante sigue mostrándolo:
 * sin esto, la segunda lectura saldría en rojo por repetido justo después del verde.
 */
class ScanDebouncer(private val windowMs: Long = 10_000) {
    private val seen = LinkedHashMap<String, Long>()

    /** true si este texto se debe procesar ahora. */
    fun shouldProcess(text: String, nowMs: Long): Boolean {
        seen.entries.removeAll { nowMs - it.value > windowMs }
        if (text in seen) return false
        seen[text] = nowMs
        return true
    }
}
