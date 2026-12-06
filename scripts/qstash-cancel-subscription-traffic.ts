#!/usr/bin/env tsx
/**
 * Cancel pending QStash schedules/messages for subscription renewal + reconcile URLs.
 *
 *   npx tsx scripts/qstash-cancel-subscription-traffic.ts --dry-run
 *   npx tsx scripts/qstash-cancel-subscription-traffic.ts --execute
 *   npx tsx scripts/qstash-cancel-subscription-traffic.ts --execute --message-id msg_...
 */
import { config } from 'dotenv';

config();

const TICK_PATH = '/api/internal/subscription-renewal-tick';
const RECONCILE_PATH = '/api/internal/subscription-renewal-reconcile';

type ScheduleRecord = { scheduleId?: string; destination?: string; cron?: string };
type LogEvent = {
  messageId?: string;
  state?: string;
  url?: string;
  path?: string;
  host?: string;
};

function qstashBase(): string {
  return (process.env.QSTASH_URL?.trim() || 'https://qstash-eu-central-1.upstash.io').replace(
    /\/$/,
    ''
  );
}

function authHeaders(): Record<string, string> {
  const token = process.env.QSTASH_TOKEN?.trim();
  if (!token) throw new Error('QSTASH_TOKEN is not set');
  return { Authorization: `Bearer ${token}` };
}

function isSubscriptionTrafficUrl(url: string): boolean {
  return url.includes(TICK_PATH) || url.includes(RECONCILE_PATH);
}

async function listSchedules(): Promise<ScheduleRecord[]> {
  const res = await fetch(`${qstashBase()}/v2/schedules`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`list_schedules_${res.status}`);
  const body = await res.json();
  if (Array.isArray(body)) return body as ScheduleRecord[];
  return (body as { schedules?: ScheduleRecord[] }).schedules ?? [];
}

async function deleteSchedule(scheduleId: string): Promise<boolean> {
  const res = await fetch(`${qstashBase()}/v2/schedules/${encodeURIComponent(scheduleId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  return res.ok || res.status === 404;
}

async function cancelMessage(messageId: string): Promise<'ok' | 'not_found' | 'failed'> {
  const res = await fetch(`${qstashBase()}/v2/messages/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (res.ok) return 'ok';
  if (res.status === 404) return 'not_found';
  return 'failed';
}

async function collectMessageIdsFromLogs(extraIds: string[]): Promise<Set<string>> {
  const ids = new Set(extraIds.filter(Boolean));
  let cursor: string | undefined;
  let pages = 0;
  const terminalStates = new Set(['DELIVERED', 'CANCELLED']);

  while (pages < 20) {
    const url = new URL(`${qstashBase()}/v2/logs`);
    if (cursor) url.searchParams.set('cursor', cursor);
    const res = await fetch(url.toString(), { headers: authHeaders() });
    if (!res.ok) break;
    const body = (await res.json()) as { cursor?: string; events?: LogEvent[] };
    for (const event of body.events ?? []) {
      const eventUrl = event.url ?? `${event.host ?? ''}${event.path ?? ''}`;
      if (!event.messageId || !isSubscriptionTrafficUrl(eventUrl)) continue;
      const state = (event.state ?? '').toUpperCase();
      if (!terminalStates.has(state)) {
        ids.add(event.messageId);
      }
    }
    if (!body.cursor || body.cursor === cursor) break;
    cursor = body.cursor;
    pages += 1;
  }

  return ids;
}

async function main(): Promise<void> {
  const execute = process.argv.includes('--execute');
  const extraMessageArgs = process.argv
    .slice(2)
    .filter(
      (a) => a.startsWith('msg_') || process.argv[process.argv.indexOf(a) - 1] === '--message-id'
    );

  const messageIds = await collectMessageIdsFromLogs(extraMessageArgs);
  const schedules = await listSchedules();
  const subscriptionSchedules = schedules.filter((s) =>
    isSubscriptionTrafficUrl(s.destination ?? '')
  );

  console.log(
    JSON.stringify({
      mode: execute ? 'execute' : 'dry-run',
      pending_message_ids: [...messageIds].sort(),
      subscription_schedules: subscriptionSchedules.map((s) => ({
        scheduleId: s.scheduleId,
        destination: s.destination,
        cron: s.cron,
      })),
    })
  );

  if (!execute) {
    console.log('Pass --execute to cancel.');
    return;
  }

  const cancelledMessages: { messageId: string; outcome: string }[] = [];
  for (const messageId of messageIds) {
    const outcome = await cancelMessage(messageId);
    cancelledMessages.push({ messageId, outcome });
  }

  const deletedSchedules: string[] = [];
  for (const schedule of subscriptionSchedules) {
    if (!schedule.scheduleId) continue;
    if (await deleteSchedule(schedule.scheduleId)) {
      deletedSchedules.push(schedule.scheduleId);
    }
  }

  const schedulesAfter = await listSchedules();
  const remaining = schedulesAfter.filter((s) => isSubscriptionTrafficUrl(s.destination ?? ''));

  console.log(
    JSON.stringify({
      cancelled_messages: cancelledMessages,
      deleted_schedule_ids: deletedSchedules,
      remaining_subscription_schedules: remaining.length,
    })
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
