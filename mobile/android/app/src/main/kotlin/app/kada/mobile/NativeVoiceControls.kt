package app.kada.mobile

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.*

/** Native call controls; approvals, credentials and task confirmation stay in the original chat UI. */
@Composable fun NativeVoiceControls(client: PortalClient?, task: String?, available: Boolean) {
    val context = LocalContext.current
    val current by VoiceCallService.current.collectAsState()
    var pending by remember { mutableStateOf<Pair<PortalClient, String>?>(null) }
    var problem by remember { mutableStateOf("") }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        val target = pending; pending = null
        if (allowed && target != null) try { VoiceCallService.start(context.applicationContext, target.first, target.second) }
        catch (error: Exception) { problem = error.message ?: "无法开始通话。" }
        else if (!allowed) problem = "请允许麦克风后，再明确开始通话。"
    }
    if (current == null || current?.live == false) {
        if (available && client != null && task != null) TextButton(onClick = {
            problem = ""; pending = client to task; permission.launch(Manifest.permission.RECORD_AUDIO)
        }) { Text("与原具名助手实时通话") }
    }
    if (problem.isNotEmpty()) Text(problem, color = MaterialTheme.colorScheme.error)
    current?.let { call -> VoiceCallCard(call) }
}

@Composable private fun VoiceCallCard(call: NativeVoiceCall) {
    val state by call.state.collectAsState()
    val lines by call.lines.collectAsState()
    val problem by call.problem.collectAsState()
    var expanded by remember(call) { mutableStateOf(false) }
    Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("实时通话 · " + call.host.computer.name, style = MaterialTheme.typography.titleSmall)
        Text(voicePhaseText(state))
        problem?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Text("音频发送到宿主配置的语音服务；任务和审批仍在原助手会话中。", style = MaterialTheme.typography.bodySmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.phase != VoicePhase.Ended) {
                TextButton(onClick = { call.mute() }) { Text(if (state.muted) "取消静音" else "静音") }
                TextButton(onClick = { call.interrupt() }) { Text("打断播放") }
                if (state.phase == VoicePhase.Interrupted) TextButton(onClick = { call.focus(true) }) { Text("恢复音频") }
                Button(onClick = { VoiceCallService.end(call.controlId) }) { Text("结束") }
            } else TextButton(onClick = { VoiceCallService.dismiss() }) { Text("关闭通话记录") }
        }
        TextButton(onClick = { expanded = !expanded }) { Text(if (expanded) "收起文字" else "查看本次文字") }
        if (expanded) Column(Modifier.heightIn(max = 220.dp).verticalScroll(rememberScrollState())) {
            for (line in lines) Text((if (line.from == "user") "你：" else "语音：") + line.text, Modifier.padding(vertical = 4.dp))
        }
    } }
}
