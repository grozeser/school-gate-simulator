export type Device = { deviceId: string; label: string; lastSeenAt: string | null };
export type DeviceSnapshot = { serverTime: string; devices: Device[] };
export type Entry = {
  event: {
    event_id: string;
    device_id: string;
    occurred_at: string;
    direction: 'ENTRY' | 'EXIT';
    card_id: string;
  };
  receivedAt: string;
};
export type Filters = { device: string; from: string; to: string };

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

export function getJournal(filters: Filters, signal: AbortSignal) {
  const query = new URLSearchParams({ limit: '100' });
  if (filters.device) query.set('device', filters.device);
  if (filters.from) query.set('from', new Date(filters.from).toISOString());
  if (filters.to) query.set('to', new Date(filters.to).toISOString());
  return Promise.all([
    read<Entry[]>('/api/passages?' + query, signal),
    read<DeviceSnapshot>('/api/devices', signal),
  ]);
}
