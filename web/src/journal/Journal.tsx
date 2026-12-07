import { useEffect, useState } from 'react';
import { getJournal, type DeviceSnapshot, type Entry, type Filters } from './api';

const emptyFilters = { device: '', from: '', to: '' };
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium', timeStyle: 'medium',
});
const date = (value: string) => dateFormat.format(new Date(value));

export function Journal() {
  const [draft, setDraft] = useState<Filters>(emptyFilters);
  const [applied, setApplied] = useState<Filters>(emptyFilters);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [snapshot, setSnapshot] = useState<DeviceSnapshot>();
  const [problem, setProblem] = useState('');
  const [invalid, setInvalid] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [rows, devices] = await getJournal(applied, controller.signal);
        if (controller.signal.aborted) return;
        setEntries(rows);
        setSnapshot(devices);
        setProblem('');
      } catch {
        if (!controller.signal.aborted) setProblem('Нет связи с сервером журнала. Повторяем запрос.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(refresh, 3000);
        }
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [applied]);

  function apply(filters: Filters) {
    if (filters.from && filters.to && new Date(filters.from) >= new Date(filters.to)) {
      setInvalid('Конец периода должен быть позже начала.');
      return;
    }
    setInvalid('');
    setLoading(true);
    setApplied({ ...filters });
  }

  return <>
    <header className="top"><div className="wrap brand">
      <span className="mark" aria-hidden="true">▥</span>
      <span>Школьная проходная</span><span className="workspace">Учебный стенд</span>
    </div></header>
    <main className="wrap">
      <h1>Журнал проходов</h1>
      <section className="devices" aria-label="Состояние устройств">
        {snapshot?.devices.map(device => {
          const online = device.lastSeenAt &&
            Date.parse(snapshot.serverTime) - Date.parse(device.lastSeenAt) <= 15000;
          return <article className="device" key={device.deviceId}>
            <div><h2>{device.label}</h2><code>{device.deviceId}</code></div>
            <div className="device-state">
              <strong className={online && !problem ? 'online' : ''}>
                {problem ? 'Статус недоступен' : online ? 'На связи' : 'Нет связи'}
              </strong>
              <span>{device.lastSeenAt ? 'Последний контакт · ' + date(device.lastSeenAt) : 'Ожидаем первый контакт'}</span>
            </div>
          </article>;
        })}
      </section>
      <section className="panel" aria-label="События проходной">
        <form className="filters" onSubmit={event => { event.preventDefault(); apply(draft); }}>
          <label>Устройство
            <select value={draft.device} onChange={event => setDraft({ ...draft, device: event.target.value })}>
              <option value="">Все устройства</option>
              {snapshot?.devices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
            </select>
          </label>
          <label>С даты и времени
            <input type="datetime-local" value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} />
          </label>
          <label>До даты и времени
            <input type="datetime-local" value={draft.to} onChange={event => setDraft({ ...draft, to: event.target.value })} />
          </label>
          <div className="actions">
            <button type="submit">Применить</button>
            <button type="button" className="reset" onClick={() => { setDraft(emptyFilters); apply(emptyFilters); }}>Сбросить</button>
          </div>
        </form>
        {invalid && <p className="warning" role="alert">{invalid}</p>}
        {problem && <p className="warning" role="alert">{problem}{entries.length > 0 && ' Показаны последние полученные данные.'}</p>}
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Таблица событий">
          <table>
            <thead><tr><th>Время прохода</th><th>Устройство</th><th>Карта</th><th>Направление</th><th>Событие</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={5}>Загружаем события…</td></tr>
                : entries.length ? entries.map(({ event }) =>
                  <tr key={event.event_id}>
                    <td>{date(event.occurred_at)}</td>
                    <td>{event.device_id}</td>
                    <td><code>{event.card_id}</code></td>
                    <td><span className={'direction ' + event.direction}>{event.direction === 'ENTRY' ? 'Вход' : 'Выход'}</span></td>
                    <td><code>{event.event_id}</code></td>
                  </tr>) : <tr><td colSpan={5}>{problem ? 'Данные недоступны.' : 'Событий за выбранный период пока нет.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <footer>Время в часовом поясе браузера · До 100 последних событий</footer>
    </main>
  </>;
}
