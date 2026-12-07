# Школьная проходная

Симулятор электронной школьной проходной с офлайн-очередью, идемпотентной записью событий и диагностикой повторных запросов через OpenTelemetry.

**Rust · Tokio · SQLite** / **Java 21 · Spring Boot · Spring Modulith · PostgreSQL** / **React · TypeScript**

![Журнал оператора с синтетическими проходами и статусом устройства](journal.png)

[Быстрый запуск](#запуск) · [Схемы и ADR](ARCHITECTURE.md) · [Результаты проверок](VERIFICATION.md) · [Исходники для изучения](REFERENCES.md)

## Что проверено

| Сценарий | Результат |
| --- | --- |
| Обычный проход | Запись в React-журнале совпала с данными API. |
| Потеря связи и перезапуск | Два события сохранились в SQLite и доставились после восстановления связи. |
| Потеря ответа после коммита | Повтор получил подтверждение. В PostgreSQL осталась одна запись, а Jaeger связал обе попытки. |
| 10 параллельных запросов с одним UUID | Один HTTP 201, девять HTTP 200 и одна запись в PostgreSQL. |

Устройство сохраняет событие до отправки и удаляет его из очереди после подтверждения того же UUID. Сервер разрешает гонку через первичный ключ PostgreSQL. Диагностический прокси может закрыть соединение уже после HTTP 201 от сервера, поэтому потерю ответа можно воспроизвести без изменения серверного API.

Это самостоятельный портфолио-проект. Предметный референс — [«Инновационная школа»](https://in-shkola.ru/cifri/). Все карты и идентификаторы синтетические.

## Запуск

Нужны Docker с Linux-контейнерами и Compose v2. Для сквозного теста нужен PowerShell. Команды выполняются из папки проекта.

```powershell
docker compose -p school-gate-portfolio up -d --build
docker compose -p school-gate-portfolio ps
```

[Журнал оператора](http://127.0.0.1:18080) · [Jaeger](http://127.0.0.1:16686)

Порт журнала по умолчанию — 18080. Переопределить его можно через переменную GATE_WEB_PORT перед запуском. При первой сборке Docker скачает зависимости. При первом запуске Flyway применит SQL-миграцию и зарегистрирует «Главный вход». Журнал обновляется каждые три секунды. Симулятор отправляет heartbeat каждые пять секунд. Устройство считается на связи, если сервер получил heartbeat или принял проход в последние 15 секунд. Временной фильтр использует интервал `[от, до)` и часовой пояс браузера.

## Демонстрация для «Инновата»

```powershell
docker compose -p school-gate-portfolio exec -T device gate-device enqueue ENTRY DEMO-CARD-001
docker compose -p school-gate-portfolio exec -T device gate-device enqueue EXIT DEMO-CARD-001
```

В журнале появятся вход и выход. Проверьте идентификатор события, устройство, время, карту и направление. Выберите «Главный вход» и задайте временной интервал.

## Демонстрация для МТС

### Потеря связи и перезапуск

```powershell
docker compose -p school-gate-portfolio stop relay
docker compose -p school-gate-portfolio exec -T device gate-device enqueue ENTRY DEMO-CARD-002
docker compose -p school-gate-portfolio exec -T device gate-device enqueue EXIT DEMO-CARD-003
docker compose -p school-gate-portfolio restart device
docker compose -p school-gate-portfolio exec -T device gate-device pending
docker compose -p school-gate-portfolio start relay
```

После перезапуска при выключенном прокси очередь содержит два события, если до проверки она была пуста. Через 15 секунд без контакта журнал покажет «Нет связи». После запуска прокси обе записи появятся в журнале, а `pending` вернёт ноль. Следующая попытка может ждать до 16 секунд из-за интервала повторов.

### Потеря ответа после фиксации

```powershell
$id = docker compose -p school-gate-portfolio exec -T device gate-device enqueue ENTRY DEMO-CARD-004 --drop-reply
docker compose -p school-gate-portfolio logs --tail 40 device relay api
$traceId = $id.Trim().Replace('-', '')
Start-Process "http://127.0.0.1:16686/trace/$traceId"
```

В журнале останется одна строка с `$id`. На первом серверном спане есть событие `passage.committed`. Прокси получает HTTP 201 и закрывает соединение до пересылки ответа. Первый клиентский спан показывает `transport_error`. При повторе сервер возвращает HTTP 200 и помечает серверный спан как `passage.already_committed`. Клиент показывает `duplicate` и удаляет событие из очереди. Идентификатор трассы стабилен между повторами, а идентификаторы спанов различаются.

## Проверки и остановка

```powershell
docker compose -p school-gate-portfolio build
pwsh -NoProfile -File ./demo/verify.ps1
docker compose -p school-gate-portfolio stop
```

Сборка запускает Rust-тест очереди после повторного открытия SQLite, проверку границ Spring Modulith и компиляцию TypeScript. Сквозная проверка генерирует синтетические записи и сверяет данные журнала, пережившую перезапуск очередь, потерянный ответ, корреляцию спанов, параллельные повторы и конфликт полезной нагрузки. Остановка сохраняет тома SQLite и PostgreSQL. Jaeger хранит трассы в памяти до остановки.

## Структура репозитория

| Путь | Назначение |
| --- | --- |
| [device](device) | Симулятор, очередь SQLite, heartbeat, повторы и клиентские спаны. |
| [server](server) | API приёма и журнала, модули устройств и проходов, миграция Flyway. |
| [web](web) | React-интерфейс оператора и Nginx для доступа к журналу. |
| [demo](demo) | Прокси потери ответа и сквозные проверки Docker Compose. |

## Код и источники

- [Схемы и архитектурное решение](ARCHITECTURE.md).
- [Разбор репозиториев и лицензии](REFERENCES.md).
- [Протокол проверок](VERIFICATION.md) и [снимок журнала](journal.png).
- Собственная реализация включает контракт события, очередь SQLite, SQL-дедупликацию, кабинет оператора, прокси сбоя и сквозные проверки. Открытые репозитории служат источниками архитектурных и диагностических приёмов.
- Стенд использует loopback-порты для журнала и Jaeger. PostgreSQL, ingest API, heartbeat и прокси доступны внутри сети Compose. Стенд рассчитан на локальную работу с синтетическими данными. Для общего доступа нужны аутентификация устройств и оператора, TLS и политика хранения данных.
