import AudioWeb from '../web/src/components/pages/contribution/speak/audio-web'
const $ = selector => document.querySelector(selector)
const panel = $('#panel')
const message = $('#message')
let recorder, timer, page, me
async function api(path, body, headers) {
  const options =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: headers || { 'Content-Type': 'application/json' },
          body: headers ? body : JSON.stringify(body),
        }
  const response = await fetch('/api/' + path, options)
  if (!response.ok) throw Error(String(response.status))
  if (response.status === 200) return response.json()
}
function run(action) {
  return async event => {
    const button = event.currentTarget
    button.disabled = true
    message.textContent = ''
    try {
      await action()
    } catch (error) {
      message.textContent = 'Хата. Яңадан сынап карагыз. ' + error.message
    } finally {
      button.disabled = false
    }
  }
}
function add(label, action) {
  const button = document.createElement('button')
  button.textContent = label
  button.onclick = run(action)
  panel.append(button)
  return button
}
function release() {
  clearTimeout(timer)
  recorder?.release()
  recorder = null
}
window.addEventListener('pagehide', release)
async function show(next) {
  release()
  page = next
  document
    .querySelectorAll('[data-page]')
    .forEach(item =>
      item.classList.toggle('active', item.dataset.page === next),
    )
  panel.replaceChildren()
  if (next === 'write') {
    panel.innerHTML =
      '<textarea maxlength="500" placeholder="Татарча җөмлә языгыз"></textarea>'
    add('Җибәрү', async () => {
      await api('v1/sentences', { sentence: $('textarea').value })
      $('textarea').value = ''
      message.textContent = 'Җибәрелде'
    })
    if (me.member) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<label>Бер юлда бер җөмлә · TXT <input id="bulk" type="file" accept=".txt"></label>',
      )
      add('Файл җибәрү', async () => {
        const file = $('#bulk').files[0]
        if (file) {
          await api('v1/tt/bulk_submissions', file, {
            'Content-Type': 'text/plain',
          })
          message.textContent = 'Җибәрелде'
        }
      })
    }
    return
  }
  if (next === 'profile') {
    me = await api('me')
    panel.innerHTML =
      '<label>Исем <input id="name" maxlength="80"></label><label>Көнлек максат <input id="goal" type="number" min="1" max="1000"></label><p>Бүгенге язмалар саны — ' +
      Number(me.today) +
      '</p>'
    $('#name').value = me.display_name
    $('#goal').value = me.daily_goal || 5
    add('Саклау', async () => {
      await api('profile', {
        name: $('#name').value,
        goal: Number($('#goal').value),
      })
      message.textContent = 'Сакланды'
    })
    return
  }
  if (next === 'admin') {
    for (const row of await api('admin/submissions')) {
      const link = document.createElement('a')
      link.href = row.url
      link.textContent = row.id
      panel.append(link)
      for (const accept of [true, false])
        add(accept ? 'Кабул итү' : 'Кире кагу', async () => {
          await api('admin/submissions/' + row.id, { accept })
          await show(next)
        })
    }
    return
  }
  const route = {
    speak: 'tt/sentences',
    listen: 'tt/clips',
    review: 'sentences/review',
  }[next]
  const [item] = await api('v1/' + route)
  if (page !== next) return
  if (!item) {
    panel.textContent = 'Әлегә эш юк. Соңрак кереп карагыз.'
    return
  }
  panel.innerHTML = '<p id="text"></p><audio controls hidden></audio>'
  $('#text').textContent = item.text
  const audio = $('audio')
  if (item.audioSrc) {
    audio.src = item.audioSrc
    audio.hidden = false
  }
  if (next === 'speak') {
    const record = add('Яздыру', async () => {
      if (!recorder) {
        recorder = new AudioWeb()
        try {
          await recorder.init()
          await recorder.start()
        } catch (err) {
          release()
          throw err
        }
        record.textContent = 'Туктату'
        timer = setTimeout(() => record.click(), 25000)
      } else {
        clearTimeout(timer)
        const { blob, url } = await recorder.stop()
        audio.src = url
        audio.hidden = false
        record.hidden = true
        add('Яңадан яздыру', () => show(next))
        add('Җибәрү', async () => {
          await api('v1/tt/clips', blob, {
            'Content-Type': blob.type,
            'sentence-id': item.id,
          })
          await show(next)
        })
      }
    })
  } else {
    for (const vote of [true, false])
      add(vote ? 'Дөрес' : 'Хаталы', async () => {
        if (next === 'listen')
          await api('v1/tt/clips/' + item.id + '/votes', { isValid: vote })
        else await api('v1/sentences/vote', { sentence_id: item.id, vote })
        await show(next)
      })
  }
  add('Киләсе', () => show(next))
}
async function start() {
  me = await api('me')
  if (me.preview) {
    $('#login').hidden = true
    $('[data-page="write"]').hidden = true
    $('details').hidden = true
    $('h1').textContent = 'Татар тавышы · Сынау'
    $('#consent p').textContent =
      'Сынау язмалары серверда саклана. Аларны башка сынаучылар тыңлый ала. Язмалар ачык җыентыкка кертелми.'
    $('#agree').nextSibling.textContent = ' Сынау өчен тавышымны яздырырга ризамын.'
  }
  $('#contact').textContent = me.contact
  if (me.member) {
    $('#login').href = '/logout'
    $('#login').textContent = 'Чыгу'
  }
  $('#consent').hidden = me.consent
  if (!me.consent) return
  $('main').hidden = false
  $('#admin').hidden = !me.admin
  document
    .querySelectorAll('.member')
    .forEach(button => (button.hidden = !me.member))
  await show('speak')
}
$('#agree').onchange = () => ($('#accept').disabled = !$('#agree').checked)
$('#accept').onclick = run(async () => {
  await api('consent', { version: me.preview ? 'preview-v1' : 'cc0-1.0-v1' })
  await start()
})
document
  .querySelectorAll('[data-page]')
  .forEach(button => (button.onclick = run(() => show(button.dataset.page))))
start().catch(() => (message.textContent = 'Сайтны яңадан ачып карагыз.'))
