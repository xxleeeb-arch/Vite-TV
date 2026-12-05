var CATALOG = [
  {
    id: 'big-buck-bunny',
    title: 'Big Buck Bunny',
    year: 2008,
    duration: 10,
    genres: ['Анимация', 'Комедия'],
    description: 'Короткометражный мультфильм о большом добродушном кролике, который отвечает на выходки трёх грызунов.',
    stream: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
  },
  {
    id: 'sintel',
    title: 'Sintel',
    year: 2010,
    duration: 15,
    genres: ['Анимация', 'Фэнтези'],
    description: 'Девушка по имени Синтел отправляется в опасное путешествие, чтобы найти дракона, которого когда-то выходила.',
    stream: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8'
  },
  {
    id: 'tears-of-steel',
    title: 'Tears of Steel',
    year: 2012,
    duration: 12,
    genres: ['Фантастика'],
    description: 'В Амстердаме группа бойцов и учёных пытается спасти мир от разрушительных роботов.',
    stream: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8'
  }
]

registerExtension({
  manifest: {
    id: 'sample-provider',
    name: 'Sample Provider',
    version: '1.0.0',
    apiVersion: 1,
    description: 'Пример источника: открытые фильмы Blender Foundation',
    author: 'Media Hub',
    hosts: []
  },

  async search(query) {
    var needle = String(query).trim().toLowerCase()
    host.log('search', needle)
    return CATALOG.filter(function (entry) {
      if (needle === '') return true
      return (
        entry.title.toLowerCase().indexOf(needle) !== -1 ||
        entry.genres.join(' ').toLowerCase().indexOf(needle) !== -1
      )
    }).map(function (entry) {
      return {
        id: entry.id,
        title: entry.title,
        year: entry.year,
        duration: entry.duration,
        genres: entry.genres,
        description: entry.description
      }
    })
  },

  async getStreams(id) {
    var entry = CATALOG.filter(function (candidate) {
      return candidate.id === id
    })[0]
    if (!entry) return []
    return [
      { url: entry.stream, quality: '480p', type: 'hls', label: 'Основной' },
      { url: entry.stream, quality: '720p', type: 'hls', label: 'Основной' },
      { url: entry.stream, quality: '1080p', type: 'hls', label: 'Основной' }
    ]
  }
})
