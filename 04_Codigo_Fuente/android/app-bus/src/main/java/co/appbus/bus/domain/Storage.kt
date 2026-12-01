package co.appbus.bus.domain

import java.io.File
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.UUID
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import co.appbus.core.api.AppJson

/** Fechas con el formato exacto que exige el backend: `2026-11-25T23:04:57.000Z` (siempre 3 decimales). */
object IsoUtc {
    private val FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

    fun format(epochMs: Long): String = FORMAT.format(Instant.ofEpochMilli(epochMs))

    fun parseMs(iso: String): Long = Instant.parse(iso).toEpochMilli()
}

/** Identificadores UUID v4 para `clientPointId` y `clientEventId` (idempotencia). */
fun interface IdGenerator {
    fun next(): String

    companion object {
        val Random = IdGenerator { UUID.randomUUID().toString() }
    }
}

/** Texto guardado de forma persistente (un archivo privado de la app, o memoria en pruebas). */
interface TextStorage {
    fun read(): String?
    fun write(text: String)
}

class InMemoryTextStorage(private var text: String? = null) : TextStorage {
    override fun read() = text
    override fun write(text: String) {
        this.text = text
    }
}

/** Archivo en el almacenamiento interno; se escribe en uno temporal y se renombra para no dejarlo a medias. */
class FileTextStorage(private val file: File) : TextStorage {
    override fun read(): String? = if (file.exists()) file.readText(Charsets.UTF_8) else null

    override fun write(text: String) {
        file.parentFile?.mkdirs()
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(text, Charsets.UTF_8)
        if (!tmp.renameTo(file)) {
            file.delete()
            tmp.renameTo(file)
        }
    }
}

/** Valor único guardado como JSON (por ejemplo, las claves del QR o el viaje en curso). */
class JsonValueStore<T>(private val storage: TextStorage, private val serializer: KSerializer<T>) {
    private val mutex = Mutex()

    suspend fun read(): T? = mutex.withLock { decode() }

    suspend fun write(value: T?) = mutex.withLock { storage.write(if (value == null) "" else AppJson.encodeToString(serializer, value)) }

    /** Lee, transforma y guarda en un solo paso. */
    suspend fun update(transform: (T?) -> T?): T? = mutex.withLock {
        val next = transform(decode())
        storage.write(if (next == null) "" else AppJson.encodeToString(serializer, next))
        next
    }

    private fun decode(): T? = storage.read()?.takeIf { it.isNotBlank() }?.let {
        runCatching { AppJson.decodeFromString(serializer, it) }.getOrNull()
    }
}

/**
 * Cola persistente con tamaño máximo: si se llena, se descartan los elementos más antiguos
 * (para posiciones, lo reciente vale más que lo viejo). Sobrevive al cierre de la app.
 */
class PersistentQueue<T>(
    private val storage: TextStorage,
    itemSerializer: KSerializer<T>,
    private val maxSize: Int,
) {
    private val serializer = ListSerializer(itemSerializer)
    private val mutex = Mutex()
    private var cache: MutableList<T>? = null

    /** Añade y devuelve cuántos elementos antiguos se descartaron por falta de espacio. */
    suspend fun add(item: T): Int = mutex.withLock {
        val items = load()
        items.add(item)
        var dropped = 0
        while (items.size > maxSize) {
            items.removeAt(0)
            dropped++
        }
        save(items)
        dropped
    }

    suspend fun peek(limit: Int): List<T> = mutex.withLock { load().take(limit) }

    suspend fun all(): List<T> = mutex.withLock { load().toList() }

    suspend fun size(): Int = mutex.withLock { load().size }

    suspend fun removeIf(predicate: (T) -> Boolean): Int = mutex.withLock {
        val items = load()
        val before = items.size
        items.removeAll(predicate)
        if (items.size != before) save(items)
        before - items.size
    }

    suspend fun clear() = mutex.withLock {
        load().clear()
        save(mutableListOf())
    }

    private fun load(): MutableList<T> = cache ?: (
        storage.read()?.takeIf { it.isNotBlank() }?.let {
            runCatching { AppJson.decodeFromString(serializer, it) }.getOrNull()
        }.orEmpty().toMutableList()
        ).also { cache = it }

    private fun save(items: List<T>) = storage.write(AppJson.encodeToString(serializer, items))
}
