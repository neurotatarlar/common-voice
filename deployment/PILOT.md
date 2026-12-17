# yasalma · Татарча тавыш җыю

## Before inviting speakers

- Assign one person to read private requests each day and handle requests before any export. Review Tatar consent wording and confirm who can participate.
- Check https://voice.yazam.tatar/tt on a phone and a computer. Verify the certificate, microphone permission and both recording and playback. Use a test environment for synthetic audio.
- Explain that participants can decline. Use only consenting adults for this pilot. Public release needs a separate review. Keep all buckets private.

## Волонтёрлар өчен

Татарча тавыш җыюны сынап карарга чакырабыз. Катнашу ирекле. Башта мәгълүматны куллану шартларын укыгыз. Тавышыгызны танырга мөмкин. Язмалар ачык җыентыкка керсә, аларны һәркем, шул исәптән коммерция максатларында да, куллана ала.

1. Тыныч урында микрофонга рөхсәт бирегез. Биш җөмләне табигый тавыш белән укыгыз.
2. Язмаларны тыңлагыз. Кирәк булса, яңадан яздырыгыз. Шәхси мәгълүмат әйтмәгез.
3. Язмаларны җибәрегез. Башка кешеләрнең ун язмасын тыңлап бәяләгез. Шикләнсәгез, калдырып торыгыз.
4. Хата очраса, нинди җайланма һәм браузер кулланганыгызны, кайсы адымда нәрсә булганын языгыз. Шәхси мәгълүматны ачык сәхифәләрдә урнаштырмагыз.

## Operator checks

Invite 5–10 people privately after the checks above. Include Android, iPhone and desktop browsers. Aim for 25–50 recordings and two independent reviews per clip. Check playback using a second browser. Verify that self-votes and duplicate votes fail. Test a private request and verify receipt. Stop if recordings go missing, consent can be bypassed or data appears publicly.

Use the restricted app connection with the common_voice search path. Read messages only in a private console. Do not copy them into public issues or logs.

```sql
SELECT id, created_at, contributor, message FROM privacy_requests
WHERE resolved_at IS NULL ORDER BY created_at;
SELECT kind, target, reasons FROM feedback WHERE reasons IS NOT NULL;
SELECT c.consent_version, count(*) AS clips,
       count(*) FILTER (WHERE reviews >= 2) AS reviewed
FROM clips c LEFT JOIN (
  SELECT clip_id, count(*) AS reviews FROM votes GROUP BY clip_id
) v ON c.id=v.clip_id GROUP BY c.consent_version;
```

Record device, browser, consent, submission, playback, review, issues and resolution. Review any reported material and pending deletion requests before approving release.
