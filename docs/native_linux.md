# Ubuntu에서 브라우저 자동화 실행

네이티브 Linux(Ubuntu)에서도 Chrome 웹 자동화를 실행할 수 있다. Node.js와 Google Chrome이 필요하다. Windows/WSL에서는 기존 PowerShell 경로를 유지한다. Windows 데스크톱 UIA·메신저 조작은 Windows 실행 환경이 필요하며 Linux 브라우저 지원과 별개다.

프로젝트 루트에서 실행:

```bash
node scripts/cu.mjs web pages --profile work
node scripts/cu.mjs web goto https://example.com --profile work
node scripts/browser_workflow.mjs doctor --profile work
```

전용 프로필은 첫 사용 시 `state/linux/chrome-profiles/<이름>`에 생성된다. 일반 Chrome 프로필을 열거나 종료하지 않는다. 기존 Windows 프로필 로그인은 이전되지 않으므로 전용 창에서 에이전트가 다시 로그인한다. 프로필 추가/삭제 전용 하위 명령은 Windows 방식 그대로 지원하지 않으며 Linux에서는 `--profile 이름`으로 생성/선택한다.

`CU_CHROME_PATH`로 Chrome 실행 파일, `CU_STATE_DIR_LINUX`로 상태 경로를 지정할 수 있다. `CU_HEADLESS=1`은 테스트용이며 기본은 보이는 창이다. Chrome PID와 전용 프로필·디버깅 포트를 확인한 경우만 연결한다. 실행 잠금이 남았을 때 임의로 일반 Chrome을 종료하지 않는다. 프로필 작업 중 비정상 종료 시 잠금 파일을 지우기 전에 해당 작업이 종료됐는지 확인한다.

기존 dry-run, stop/resume, 대상 탭 확인, 쓰기 결과 확인 및 화면 증거 기능을 유지한다. `web unpin --profile 이름`은 고정 탭을 해제한다. 원격 사이트 변경·발송은 각 작업의 사용자 승인 범위에 따라 수행한다.

검증: 실제 Chrome 로컬 페이지 열기/입력/클릭/dry-run/읽기/캡처, CDP 레시피 실행 및 audit PASS. 기존 cu-cli, browser-workflow 테스트와 web-helpers 37개 PASS. 모든 웹사이트·Windows 데스크톱 기능의 전체 호환성을 의미하지 않는다.
