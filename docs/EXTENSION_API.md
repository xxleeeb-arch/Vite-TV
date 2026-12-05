# Extensions API v1

Расширение — один `.js`-файл, который добавляет в приложение источник контента: умеет искать медиа и отдавать видеопотоки.

## Среда выполнения

Файл выполняется в изолированном Web Worker. Недоступны `window`, `document`, `localStorage`, `importScripts` и прямой `fetch`. Доступны стандартный JavaScript (ES2020), `JSON`, `URL`, `TextEncoder`, `TextDecoder`, `setTimeout` и глобальные `registerExtension` и `host`.

Один файл — один модуль. Зависимости нужно собрать в этот файл заранее (esbuild, rollup).

## Регистрация

Файл должен вызвать `registerExtension` ровно один раз:

```js
registerExtension({
  manifest: {
    id: 'my-provider',
    name: 'My Provider',
    version: '1.0.0',
    apiVersion: 1,
    description: 'Короткое описание',
    author: 'Имя автора',
    hosts: ['media.example.com']
  },
  async search(query) {
    return []
  },
  async getStreams(id) {
    return []
  }
})
```

## Манифест

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | string | да | Уникальный идентификатор: `a-z`, `0-9`, `-`, `_`, длина 3–40 |
| `name` | string | да | Название в списке расширений |
| `version` | string | да | Версия в формате semver |
| `apiVersion` | number | да | Версия API, сейчас `1` |
| `description` | string | нет | Описание |
| `author` | string | нет | Автор |
| `hosts` | string[] | да | Домены, к которым разрешён `host.http`. Пустой массив — сеть недоступна |

Расширение с неподдерживаемым `apiVersion` не подключается.

## Метод `search(query)`

Принимает строку запроса. Пустая строка означает «показать каталог по умолчанию». Возвращает `Promise<MediaItem[]>`.

```ts
interface MediaItem {
  id: string
  title: string
  year?: number
  rating?: number
  description?: string
  poster?: string
  backdrop?: string
  duration?: number
  genres?: string[]
}
```

| Поле | Описание |
| --- | --- |
| `id` | Уникален внутри расширения, строка до 200 символов. Передаётся в `getStreams` |
| `rating` | Число от 0 до 10 |
| `duration` | Длительность в минутах |
| `poster` | Абсолютный URL или `data:`-URI, пропорции 2:3 |
| `backdrop` | Абсолютный URL или `data:`-URI, пропорции 16:9 |

Максимум 200 элементов в ответе. Лишние отбрасываются.

## Метод `getStreams(id)`

Принимает `id` из результата `search`. Возвращает `Promise<StreamSource[]>`. Для неизвестного `id` возвращается пустой массив.

```ts
interface StreamSource {
  url: string
  quality: '480p' | '720p' | '1080p'
  type: 'hls' | 'mp4'
  label?: string
}
```

| Поле | Описание |
| --- | --- |
| `url` | Абсолютный `http(s)` URL потока |
| `type` | `hls` для `.m3u8`, `mp4` для файла |
| `quality` | Метка качества для выбора в плеере |
| `label` | Подпись источника, например `Основной` или `Зеркало` |

Для `mp4` метка `quality` — реальное разрешение файла. Для `hls` метка задаёт верхний предел: плеер выберет самый высокий уровень мастер-плейлиста с высотой не больше значения. Один мастер-плейлист можно вернуть с несколькими метками.

Пара `quality` + `type` должна быть уникальной в ответе.

## Объект `host`

### `host.http(url, init?)`

Сетевой запрос через платформу (Electron main-процесс или `CapacitorHttp`), без ограничений CORS.

```ts
host.http(url: string, init?: {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
}): Promise<{
  status: number
  ok: boolean
  headers: Record<string, string>
  text: string
}>
```

Правила:

- Хост URL должен совпадать с одним из `manifest.hosts` или быть его поддоменом
- Только `http:` и `https:`
- Размер ответа до 5 МБ
- Таймаут 15 секунд

Разбор JSON выполняет само расширение: `JSON.parse(response.text)`.

### `host.log(...args)`

Выводит сообщение в консоль приложения с префиксом `id` расширения.

## Ошибки

Исключение внутри `search` или `getStreams` показывается пользователю как сообщение об ошибке источника. Приложение не падает. Вызов, который не завершился за 20 секунд, прерывается с кодом `timeout`.

Ответ с неверной структурой отбрасывается целиком с кодом `invalid-response`.

## Установка

- Расширения → «Загрузить файл» — выбор локального `.js`
- Расширения → «Установить по ссылке» — загрузка `.js` по `https`-URL, удобно на Android TV

Исходный код сохраняется в локальном хранилище и подключается при каждом запуске. Расширение можно отключить или удалить в том же меню.

## Безопасность

Расширение не получает доступа к файловой системе, DOM приложения и данным других расширений. Пользователь отвечает за источник файла: подключайте только расширения, которым доверяете.

## Минимальный пример

```js
registerExtension({
  manifest: {
    id: 'local-server',
    name: 'Local Media Server',
    version: '1.0.0',
    apiVersion: 1,
    hosts: ['192.168.1.10']
  },
  async search(query) {
    const response = await host.http('http://192.168.1.10:8080/api/search?q=' + encodeURIComponent(query))
    return JSON.parse(response.text).items.map((item) => ({
      id: String(item.id),
      title: item.title,
      year: item.year,
      poster: item.poster
    }))
  },
  async getStreams(id) {
    return [
      { url: 'http://192.168.1.10:8080/stream/' + id + '/master.m3u8', quality: '1080p', type: 'hls' }
    ]
  }
})
```
