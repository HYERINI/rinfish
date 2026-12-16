// 맨 먼저: 게임 모듈이 읽히면서 바로 모델을 받기 시작하므로(useGLTF.preload) 그 전에 주소에 지문을 붙이게 해 둔다
import './game/installAssetVersions'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
