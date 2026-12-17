export function consentDestination(path) {
  return typeof path === 'string' &&
    /^\/(tt|en)(?:\/(?:speak|listen|write|review|languages|guidelines|about))?$/.test(
      path,
    )
    ? path
    : '/tt'
}

export function notice(req, res, form = false) {
  const tt = !req.path.startsWith('/en')
  res.set({
    'Content-Security-Policy':
      "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
  })
  res.send(`<!doctype html><html lang="${tt ? 'tt' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" type="image/png" href="/favicon.png"><title>yasalma</title>
 <main><h1>yasalma · ${tt ? 'Татарча тавыш җыю' : 'Tatar speech collection'}</h1>
 <p>${tt ? 'Бу бәйсез проектны Mozilla түгел, yasalma алып бара. Сезнең тавышыгызны танырга мөмкин. Үз тавышыгызны гына яздырыгыз. Шәхси мәгълүмат кертмәгез.' : 'This independent project is operated by yasalma, separately from Mozilla. Your voice may identify you. Record only yourself and omit personal information.'}</p>
 <p>${tt ? 'Тикшерелгән аудио һәм текстлар тәхәллүсле код белән ачык җыентыкта бастырыла ала. Аларны һәркем, шул исәптән коммерция максатларында һәм ясалма интеллект өйрәтү өчен дә, куллана ала. Таратылган күчермәләрне кире кайтарып булмый.' : 'Approved recordings and text may be published with a pseudonymous identifier. Anyone may reuse them, including commercially and for AI training. Distributed copies cannot be recalled.'} <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a></p>
 <p>${tt ? 'Аудио Backblaze серверларында, текстлар, бәяләр, ризалык вакыты һәм кулланучы коды Aiven базасында саклана. Сессия өчен cookie кулланыла. Сорау яки мәгълүматны бетерү үтенечен монда языгыз.' : 'Backblaze stores audio. Aiven stores text, votes, consent timestamps and contributor IDs. A cookie identifies your session. Send a private question or deletion request here.'}</p>
 <form id="contact" method="post" action="/api/privacy-request"><label>${tt ? 'Хәбәр хәзерге сессия белән бәйләнә. Җавап кирәк булса, элемтә мәгълүматын калдырыгыз.' : 'Linked to this session. Include a contact method if you want a reply.'}<textarea required maxlength="1500" name="message"></textarea></label><button>${tt ? 'Җибәрү' : 'Send privately'}</button></form>
 ${form ? `<form method="post" action="/api/consent"><input type="hidden" name="destination" value="${consentDestination(req.path)}"><label><input required type="checkbox" name="version" value="cc0-1.0-v1">${tt ? 'Минем бу материалны CC0 шартларында тапшырырга хокукым бар. Мин бу шартларга һәм мәгълүматымны югарыда күрсәтелгәнчә эшкәртүгә ризамын.' : 'I have the right to dedicate my contributions under CC0. I agree to do so and consent to the data processing described above.'}</label><button>${tt ? 'Дәвам итү' : 'Continue'}</button></form>` : ''}
 <p><a href="https://huggingface.co/yasalma">Hugging Face</a> · <a href="https://github.com/neurotatarlar">GitHub</a> · <a href="https://github.com/neurotatarlar/common-voice">Source</a></p></main></html>`)
}
