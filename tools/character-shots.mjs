// 캐릭터 생김새 사진 (헤드리스 Chrome): 프리셋 4개(남·여, 농부·레인저, 기본·대체 색)를 꾸미기 화면 미리보기로 찍는다.
// 캐릭터 파일(public/models/characters)을 다시 만든 전후에 돌려서 눈으로 비교한다. 미리보기가 돌고 있어 픽셀 비교는 맞지 않는다
// 준비: npx vite --port 5190 --strictPort --host 127.0.0.1
// 사용: node tools/character-shots.mjs [게임 주소] <저장 폴더>
import { writeFileSync, mkdirSync } from 'node:fs'
import { openGame, wait } from './game-page.mjs'
const [GAME, OUT] = process.argv.slice(2)
if (!OUT) throw new Error('게임 주소와 저장 폴더를 주세요')
mkdirSync(OUT, { recursive: true })
for (const preset of [0, 1, 2, 3]) {
  const g = await openGame(GAME, 'desktop', { preset })
  await g.evaluate(`(async () => { const { useSessionStore } = await __mod('/src/game/stores/sessionStore.ts'); useSessionStore.getState().setMode('wardrobe'); return true })()`)
  await wait(5000)
  const r = await g.evaluate(`(() => { const b = document.querySelector('.cc-preview').getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height, scale: 1 } })()`)
  const shot = await g.send('Page.captureScreenshot', { format: 'png', clip: r })
  writeFileSync(`${OUT}/preset${preset}.png`, Buffer.from(shot.result.data, 'base64'))
  console.log('preset', preset, 'errors', g.errors.length, g.errors.slice(0, 2))
  await g.close()
}
