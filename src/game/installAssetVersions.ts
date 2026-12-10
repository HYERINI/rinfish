import { installAssetVersions } from './assetVersion'

// main.tsx 가 가장 먼저 불러오는 모듈. 다른 import 보다 먼저 실행돼야 모든 모델 주소에 지문이 붙는다
installAssetVersions()
