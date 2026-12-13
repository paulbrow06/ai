export function log(level, message) {
  console.error(`[github-assistant] ${level} ${message}`);
}

// Also forwards the line to the client when it has asked for MCP logs.
export async function logToClient(server, level, message, sessionId) {
  log(level, message);
  try {
    await server.sendLoggingMessage({ level, data: message }, sessionId);
  } catch {
    // The client never called logging/setLevel. stderr already has the line.
  }
}
