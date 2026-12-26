import { handleSchedule } from '@vercel/schedules';

/**
 * Vercel Schedules Private Function: Dormitory ("หอพักอิ่มสุข") Keep-Alive
 * Schedule: "0 8 *\/3 * *" (Asia/Bangkok) -> Every 3 days at 08:00 Thailand time.
 * Targets the dedicated `dorm_imsook` schema in Supabase to prevent auto-pause
 * and logs heartbeat runs into `dorm_imsook.dorm_keepalive_logs`.
 */
export const POST = handleSchedule(async (metadata) => {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabaseKey = (process.env.SUPABASE_KEY || process.env.VITE_SUPABASE_KEY || '').trim();

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Dorm keep-alive misconfigured: missing SUPABASE_URL or SUPABASE_KEY');
  }

  const executionId = metadata.executionId || `dorm-vsched-${Date.now()}`;
  const scheduledIso =
    metadata.scheduledAt instanceof Date
      ? metadata.scheduledAt.toISOString()
      : String(metadata.scheduledAt || new Date().toISOString());
  const note = `Vercel Schedule (${metadata.name || 'dorm-imsook-keepalive'}) scheduledAt=${scheduledIso}`;

  const t0 = Date.now();
  const readRes = await fetch(`${supabaseUrl}/rest/v1/rooms?select=id`, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Accept-Profile': 'dorm_imsook',
      Prefer: 'count=exact'
    },
    signal: AbortSignal.timeout(10000)
  });

  if (!readRes.ok) {
    const detail = await readRes.text().catch(() => '');
    throw new Error(`Dorm keep-alive read failed HTTP ${readRes.status}: ${detail}`);
  }

  const roomsArr = await readRes.json().catch(() => []);
  const latencyMs = Date.now() - t0;

  const writeRes = await fetch(`${supabaseUrl}/rest/v1/dorm_keepalive_logs`, {
    method: 'POST',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Profile': 'dorm_imsook',
      'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=minimal'
    },
    body: JSON.stringify([
      {
        id: executionId,
        source: 'vercel-schedule',
        note,
        latency_ms: latencyMs,
        rooms_count: Array.isArray(roomsArr) ? roomsArr.length : 0,
        pinged_at: new Date().toISOString()
      }
    ]),
    signal: AbortSignal.timeout(10000)
  });

  if (!writeRes.ok) {
    const detail = await writeRes.text().catch(() => '');
    throw new Error(`Dorm keep-alive write failed HTTP ${writeRes.status}: ${detail}`);
  }

  console.log(
    '[dorm-imsook-keepalive] OK:',
    JSON.stringify({ executionId, latencyMs, roomsCount: Array.isArray(roomsArr) ? roomsArr.length : 0 })
  );
});
