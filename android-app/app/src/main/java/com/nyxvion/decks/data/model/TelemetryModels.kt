package com.nyxvion.decks.data.model

import kotlinx.serialization.Serializable

@Serializable
data class CpuTelemetry(
    val percent: Double = 0.0,
    val cores_logical: Int = 1,
    val freq_mhz: Double? = null,
    val history: List<Double> = emptyList()
)

@Serializable
data class MemoryTelemetry(
    val percent: Double = 0.0,
    val used_gb: Double = 0.0,
    val total_gb: Double = 0.0,
    val history: List<Double> = emptyList()
)

@Serializable
data class GpuTelemetry(
    val name: String? = null,
    val utilization_percent: Double? = null,
    val vram_used_mb: Double? = null,
    val vram_total_mb: Double? = null,
    val temperature_c: Double? = null
)

@Serializable
data class TelemetrySnapshot(
    val timestamp: Double? = null,
    val ts: Double? = null,
    val uptime_sec: Long = 0L,
    val cpu: CpuTelemetry = CpuTelemetry(),
    val memory: MemoryTelemetry = MemoryTelemetry(),
    val gpu: GpuTelemetry? = null
)

@Serializable
data class AudioState(
    val volume: Int = 50,
    val muted: Boolean = false,
    val supported: Boolean = true
)

@Serializable
data class NowPlayingState(
    val available: Boolean = false,
    val title: String? = null,
    val artist: String? = null,
    val playing: Boolean = false
)

@Serializable
data class MediaStatePayload(
    val volume: Int = 50,
    val muted: Boolean = false,
    val supported: Boolean = true,
    val now_playing: NowPlayingState? = null
)

@Serializable
data class AgentMonitor(
    val index: Int = 1,
    val width: Int = 1920,
    val height: Int = 1080,
    val left: Int = 0,
    val top: Int = 0,
    val label: String = "Ekran 1"
)

@Serializable
data class AgentStatus(
    val connected: Boolean = false,
    val hostname: String? = null,
    val platform: String? = null,
    val agent_version: String? = null,
    val connected_at: Double? = null,
    val monitors: List<AgentMonitor> = emptyList(),
    val last_frame_at: Double? = null
)

@Serializable
data class MonitorsResponse(
    val monitors: List<AgentMonitor> = emptyList(),
    val has_secondary: Boolean = false,
    val source: String = "virtual"
)

@Serializable
data class PowerResult(
    val action: String = "",
    val executed: Boolean = false,
    val dry_run: Boolean = false,
    val message: String = ""
)

@Serializable
data class ScreenMeta(
    val index: Int = 1,
    val width: Int = 1920,
    val height: Int = 1080,
    val label: String = "Ekran 1",
    val monitor: Int = 1,
    val fps: Int = 30,
    val quality: Int = 65,
    val max_width: Int = 1280,
    val source: String = "virtual"
)
