var WORKER_HOST = 'tmdb-proxy.xeedy60047.workers.dev'
var TMDB_BASE_URL = 'https://' + WORKER_HOST + '/3'
var TMDB_IMAGE_BASE = 'https://' + WORKER_HOST + '/t/p/w500'

var TMDB_READ_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIwNDE1Y2JjMjhjMjNhZmFlNmQ5YmQ1MjJhNmE3Yzc0MiIsIm5iZiI6MTc5NjQ0NTc4Ni43ODU5OTk4LCJzdWIiOiI2YjEzOTY1YTljYWY2ZWI0YzRlZmI3OTUiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.uXgjAFjDq1etG-DN4ckCm3ie4E_4oU3bdw7BsWPCmf4'

var GENRE_MAP = {
  28: 'Боевик',
  12: 'Приключения',
  16: 'Анимация',
  35: 'Комедия',
  80: 'Криминал',
  99: 'Документальный',
  18: 'Драма',
  10751: 'Семейный',
  14: 'Фэнтези',
  36: 'История',
  27: 'Ужасы',
  10402: 'Музыка',
  9648: 'Детектив',
  10749: 'Мелодрама',
  878: 'Фантастика',
  10770: 'ТВ-фильм',
  53: 'Триллер',
  10752: 'Военный',
  37: 'Вестерн'
}

function mapMovie(item) {
  var year = item.release_date ? Number(item.release_date.slice(0, 4)) : 0
  var genres = (item.genre_ids || []).map(function (gid) {
    return GENRE_MAP[gid] || 'Фильм'
  })

  return {
    id: 'tmdb:' + item.id,
    title: item.title || item.original_title || 'Без названия',
    year: year,
    duration: 0,
    genres: genres,
    description: item.overview || 'Описание отсутствует.',
    poster: item.poster_path ? TMDB_IMAGE_BASE + item.poster_path : ''
  }
}

registerExtension({
  manifest: {
    id: 'tmdb-catalog',
    name: 'TMDB Catalog',
    version: '1.0.0',
    apiVersion: 1,
    description: 'Каталог фильмов и поиск через TMDB (через Cloudflare Worker)',
    author: 'Media Hub',
    hosts: ['tmdb-proxy.xeedy60047.workers.dev']
  },

  async search(query) {
    var needle = String(query || '').trim()
    host.log('tmdb search:', needle)

    var endpoint = needle === ''
      ? TMDB_BASE_URL + '/movie/popular?language=ru-RU&page=1'
      : TMDB_BASE_URL + '/search/movie?language=ru-RU&query=' + encodeURIComponent(needle) + '&page=1'

    try {
      var response = await fetch(endpoint, {
        headers: {
          'Authorization': 'Bearer ' + TMDB_READ_TOKEN,
          'Accept': 'application/json'
        }
      })

      if (!response.ok) {
        host.log('TMDB HTTP error:', response.status)
        return []
      }

      var data = await response.json()
      return (data.results || []).map(mapMovie)
    } catch (err) {
      host.log('TMDB fetch failed:', String(err))
      return []
    }
  },

  async getStreams(id) {
    var tmdbId = String(id).replace('tmdb:', '')
    host.log('getStreams for tmdbId:', tmdbId)

    return []
  }
})
