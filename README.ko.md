[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md) | 한국어 | [Español](README.es.md)

# teamlead

목표 하나를 주면 병렬로 돌릴 수 있는 작업 라인으로 나눠 여러 하위 에이전트에 맡기고, 마지막에 보고서 한 부로 합칩니다. 호스트 없이도 쓸 수 있고, DeepSeek Harness 안에서도 쓸 수 있습니다.

![데스크톱 작업 패널](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/desktop-playtest.jpg)

## 호스트 없이: 명령 하나

```bash
npx -y @xiangyixie/teamlead run "feedback.csv의 피드백을 세 가지 주제로 묶고 0.8.0 릴리스 노트를 한 페이지 써서 둘 다 deliverables/에 넣어 줘"
```

하위 작업은 이미 설치하고 로그인한 `claude` 또는 `codex`로 실행합니다. 진행 상황은 `~/.teamlead/state`에 남으므로 프로세스를 종료해도 사라지지 않습니다. `teamlead status <runId> --wait 600`으로 이어서 기다리고, `teamlead report <runId>`로 보고서만 가져옵니다. `teamlead doctor`로 어떤 명령을 쓰는지 먼저 확인하세요.

다른 명령도 됩니다: `--agent-command "gemini -p -"` — stdin에서 prompt를 읽고 stdout에 답을 쓰면 됩니다. 명령 전체를 `TEAMLEAD_AGENT_COMMAND`에 넣어도 됩니다.

Claude Code / Cursor의 MCP 설정:

```json
{
  "mcpServers": {
    "teamlead": { "command": "npx", "args": ["-y", "@xiangyixie/teamlead", "mcp"] }
  }
}
```

## 설치

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

데스크톱: **플러그인** → **Add plugin** → `@xiangyixie/teamlead`. 설치 후 DSH를 재시작합니다. 세션과 같은 모델 라우트로 동작하므로 추가 API key는 필요 없습니다. 짧은 영어 설명은 [README.en.md](README.en.md)에 있습니다.

아래는 전체 설명서입니다.

---

## 왜 만들었나

한 사람이 동시에 챙길 수 있는 세션은 대략 3~5개입니다. 그 이상이면 당신이 스케줄러가 됩니다. 누가 어느 부분을 맡았는지, 어디까지 했는지, 어느 라인이 답을 기다리는지, 산출물이 어디 있는지. 창을 바꾸고, 배경을 다시 설명하고, 오류를 다른 세션에 옮겨 전하고, 마지막에는 결과를 직접 이어 붙입니다.

저는 평소에 세션을 아주 많이 돌립니다. 논문 실험을 설계하고 데이터를 내려받는 세션, 학습통과 딩톡 과제를 하는 세션, 게임 개발을 진행하는 세션 몇 개, PR을 처리하는 세션 하나. 진행 상황은 각자의 컨텍스트에 남아 있고 서로의 존재를 모릅니다. 그래서 저는 세션을 하나씩 챙깁니다. 다음에 할 일을 프롬프트로 보내고, 이 작업을 전에 어느 세션에서 했는지 찾아보고, 일을 나눠 주고, 세션 자체를 만들고 보관하고 삭제합니다.

dsh-superagent는 그 층을 대신 맡습니다. 목표를 한 문장 건네면 병렬로 돌릴 수 있는 작업 라인으로 쪼개 세션에 맡깁니다. 각 라인의 진행, 산출물, 중간에 추가한 요구는 하나의 대화로 돌아옵니다. 끝나면 정리된 요약 한 부를 받습니다. 멈춰 묻는 것은 당신의 결정이 필요할 때뿐입니다.

일을 나누기 전에 저장소 본체(모듈, 진입점, 의존성, 규약)를 읽습니다. 어디를 건드려야 하는지 알기 때문에 프로젝트 설명을 매번 다시 할 필요가 없습니다.

사람이 직접 돌리면 이렇게 됩니다.

- 탭을 늘어놓고 누가 무엇을 하는지, 어느 라인이 내 답을 기다리는지 기억한다
- 창을 바꿔 배경을 다시 설명하고 스크린샷을 다시 붙인다
- 라인마다 진행을 확인하고 다음 단계를 재촉한다
- 여러 갈래 산출물을 한곳에 복사하고 요약을 직접 쓴다

![데스크톱 사이드바의 「슈퍼 에이전트」 진입점](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/sidebar-entry.png)

## 30초 시작하기

1. **설치.** 데스크톱: **플러그인** → **Add plugin** → `@xiangyixie/teamlead`. CLI:

   ```bash
   dsh plugin --profile web add @xiangyixie/teamlead
   ```

   설치 후 **DSH 재시작**. 기본 라우트는 `deepseek-official` / `deepseek-flash`이며, 호스트를 시작하는 환경에 key를 넣습니다: `export DEEPSEEK_API_KEY=sk-...` (PowerShell: `$env:DEEPSEEK_API_KEY="sk-..."`).

2. **열기.** 사이드바의 **슈퍼 에이전트** 클릭 (CLI 호스트는 출력되는 로컬 콘솔 주소를 연다).

3. **한 문장 보내기.**

   > 이번 주 일을 한 번에 정리해 줘: feedback.csv의 피드백을 세 가지 빈출 주제로 묶고, 0.8.0 릴리스 노트 한 페이지를 써서 둘 다 deliverables/에 넣어.

4. **쪼개지는 것을 보기.** 병렬로 돌릴 수 있는지 판단해 목표를 여러 작업 라인으로 나눠 동시에 진행하고, 각 라인의 진행 상황을 같은 대화에 남깁니다.

5. **종합 받기.** 모두 끝나면 종합 보고서 하나가 나옵니다. 산출물은 바로 열 수 있습니다. 작업 공간 밖 쓰기나 권한 상승이 필요한 동작은 한 번 멈춰 확인합니다.

<!-- 데모 GIF 자리: 영상 확정 후 ![dsh-superagent 데모](docs/images/demo.gif) 로 교체 -->

## 무엇을 대신 관리해 주는가

- **목표를 넘긴다.** 무엇을 원하는지 한 문장으로 말합니다. 그러면 스스로 병렬화할 수 있는 하위 작업으로 계획하고, 기본적으로 네 개를 동시에 실행합니다. 단계를 쪼갤 필요가 없습니다.
- **한 대화에서 따라간다.** 각 작업 라인의 진행 상황과 산출물이 같은 대화에 남습니다. 전부 완료되면 종합 보고서가 나옵니다. 산출물은 바로 클릭해서 열 수 있습니다.
- **위험한 동작은 직접 승인한다.** 작업 공간 밖에 파일을 쓰거나 권한 상승이 필요한 동작이면 멈춥니다. 카드를 띄워 출처, 도구, 경로, 이유를 적습니다. 당신이 승인해야 계속합니다. 승인하지 않으면 취소합니다. 임의로 결정하지 않습니다.

### 작업 라인 카드: 여러 작업을 함께 실행

![콘솔 대화의 작업 라인 카드](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-task-lines.png)

### 전부 완료: 종합과 산출물

![전부 완료된 종합과 산출물](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-summary.png)

### 당신의 승인이 필요할 때만 카드가 나타난다

![결정을 기다리는 승인 카드](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/approval-card.png)

## 빠른 시작

세 단계입니다. 데스크톱과 명령줄은 같은 플러그인 집합을 사용합니다. 각 단계마다 어디를 클릭해야 하는지 적었습니다.

### 1. 설치

데스크톱: 사이드바 **플러그인** → **Add plugin** → `@xiangyixie/teamlead` 입력 → 설치.

명령줄:

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

설치 후 **DSH를 재시작**하세요. 플러그인은 호스트가 시작될 때 한 번만 로드됩니다. 「발견」 페이지에서 [플러그인 인덱스](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/plugin-index.json)를 추가한 뒤 그 인덱스에서 설치할 수 있습니다. 업그레이드는 항상 먼저 `remove`한 다음 `add`합니다.

### 2. 모델 하나 구성

기본 profile은 `deepseek-official` / `deepseek-flash`를 사용합니다. key를 호스트를 시작하는 그 환경에 넣으세요:

```bash
export DEEPSEEK_API_KEY=sk-...      # PowerShell: $env:DEEPSEEK_API_KEY="sk-..."
```

이미 정상적으로 대화가 되는 profile은 바꿀 필요가 없습니다. DashScope, 자체 게이트웨이 등 다른 라우트로 바꾸려면 [다른 라우트](#다른-라우트)를 참고하세요.

### 3. 처음 실행

재시작 후 사이드바의 **슈퍼 에이전트**를 클릭하고(명령줄 호스트: 그것이 출력하는 로컬 콘솔 주소를 여세요), 입력창에 한 마디 보내세요:

> 이번 주 일을 한꺼번에 정리해 줘: feedback.csv의 피드백을 세 가지 고빈도 문제로 분류하고, 0.8.0 릴리스 노트 한 장을 써서, 둘 다 deliverables/에 넣어 줘.

작업 라인이 즉시 실행되기 시작하고, 진행 상황, 종합, 산출물이 모두 이 하나의 대화에 있습니다. `npm test` 같은 명령을 실행해야 하는 worker는 먼저 [worker별 명령 권한 설정](#worker별-명령-권한-설정)을 켜야 합니다.

## 자주 묻는 질문

**왜 나에게 물어보는가?**

작업 공간 경계를 넘거나 권한 상승이 필요한 동작만 물어봅니다. 카드에는 출처(어느 작업 라인, 어느 하위 작업), 도구 이름, 대상 경로, 이유가 적힙니다. 10분이 넘도록 답하지 않으면 취소로 처리되며, 자동으로 승인되지 않습니다.

**데스크톱을 설치하지 않아도 되는가?**

됩니다. 플러그인은 DeepSeek Harness 위에 붙어 있고, `dsh --profile web`으로 띄운 로컬 호스트에도 콘솔, 작업 라인, 승인 카드가 있습니다. 데스크톱은 사이드바 진입점이 추가로 있을 뿐이며, 주소를 외울 필요가 없다는 점이 다릅니다.

**비용은 대략 얼마인가?**

한 번의 run에는 최소 한 번의 계획, 각 하위 작업마다 여러 번의 모델 호출, 그리고 한 번의 종합이 포함됩니다. 문서에 있는 하위 작업 두 개짜리 예시는 4회 호출, 약 4.6k 입력 / 0.5k 출력 token입니다. 작업이 길수록 호출이 많아집니다. 기본적으로 가격이 내장되어 있지 않으며, `pricing`에 설정하면 각 run마다 금액을 출력합니다. 또한 `maxModelCallsPerRun`(기본 80)이라는 하드 상한이 있고, `maxTokensPerRun`은 기본 `0`(Token 하드 상한 미설정)이며 사용자가 명시적으로 설정할 때만 활성화됩니다.

## 언제 쓰지 말아야 하는가

모델 호출 한 번으로 끝나는 일, 하위 agent에게 추가로 위임해야 하는 작업(깊이 상한은 1), 하위 agent에게 별도 자격 증명이나 더 강한 격리가 필요한 상황에는 비효율적입니다. 각 run마다 계획과 종합 비용을 한 번씩 추가로 부과하며, 지연에 극도로 민감한 단일 단계 작업에도 적합하지 않습니다.

## 환경 요구 사항

- Node `>= 24.9.0`.
- DeepSeek Harness `>= 0.2.2-rc.1 < 0.3.0`, 그리고 base bundle(`tools`, `agents`, `subagents`) 포함.
- 도구를 호출할 수 있는 모델 라우트 하나, 그리고 key가 환경에 들어가 있을 것.

## 구성

`<profile>/cordis.patch.yml`에 행 구성을 작성합니다:

```yaml
- id: superagent
  config:
    maxSubtasks: 8
    maxParallel: 4
    maxActiveRuns: 2
```

| 구성 항목 | 기본값 | 의미 |
| --- | --- | --- |
| `stateDir` | `$DSH_HOME/state/superagent` | run 상태 루트 디렉터리. |
| `provider` | `spawn` | planner, worker, aggregator가 사용하는 하위 agent 백엔드. |
| `childProvider` | 부모 따름 | 선택적인 하위 agent provider 라우트 오버라이드. |
| `childModel` | 부모 따름 | 선택적인 하위 agent 모델 오버라이드. |
| `childPreset` | 없음 | 하위 agent가 사용하는 agent preset. preset이 하위 agent의 도구 집합을 결정합니다. 이 호스트에는 run별로 도구를 필터링하는 기능이 없습니다. |
| `reviewerEnabled` | `false` | 성공한 worker 응답마다 독립적인 reviewer 하위 agent 호출을 한 번 추가합니다. 통과하지 못하거나 검증할 수 없으면 하위 작업은 `unverified`가 되며 worker를 다시 실행하지 않습니다. |
| `reviewerModel` | 부모 따름 | reviewer 전용 모델 오버라이드. reviewer를 켜야만 적용됩니다. |
| `reviewerPreset` | 없음 | reviewer를 켤 때 필수이며, 반드시 제한된 preset을 명시적으로 사용해야 합니다. 구성하지 않으면 reviewer를 spawn하지 않고 하위 작업은 `unverified`가 됩니다. |
| `plannerPreset` | 없음 | planner 하위 agent에만 쓰는 preset. 도구가 없는 preset을 사용하세요. planner는 자신의 prompt만 읽고 JSON을 반환하는데, 상속된 도구는 오히려 계획 대신 한 라운드의 도구 호출을 유발합니다. 호스트가 `agentPresets` 레지스트리를 조합할 수 있어야 합니다. |
| `plannerProvider` | 부모 따름 | 선택 사항, planner 하위 agent의 provider 라우트 오버라이드. |
| `plannerModel` | 부모 따름 | 선택 사항, planner 하위 agent의 모델 오버라이드. 계획은 한 번의 JSON 턴일 뿐이므로, 여기서 더 강한 모델로 바꾸는 것이 보통 worker가 다 돌아간 뒤 계획을 고치는 것보다 저렴합니다. |
| `plannerTimeoutSeconds` | `120` | 단일 계획 시도의 벽시계 상한. 초과하면 이번 시도가 중지되고 기록됩니다. 대체 worker를 띄우지는 않습니다. |
| `plannerMaxModelCalls` | `20` | 계획 단계에서 여러 시도에 걸쳐 쓸 수 있는 모델 호출 수입니다. `0`은 제한 없음입니다. 다 쓰면 "계획 불가"로 실패하며, run 전체의 예산을 빨아들이지 않습니다. |
| `maxSubagentDepth` | `1` | 하위 agent가 더 아래로 위임할 수 있는 층수. `1`은 손자 agent를 금지하고, `provider-managed`은 백엔드에 맡깁니다. |
| `commandWorkerPermission` | `inherit` | "계획 항목에 명령 능력을 선언한" worker(`shell`, `bash`, `pwsh`, …)에 사용하는 샌드박스 모드. `danger-full-access`는 이런 worker가 `workspace-write` 호스트에서 실제로 명령을 실행하게 합니다. 다른 하위 agent는 상속을 유지합니다. [worker별 명령 권한 설정](#worker별-명령-권한-설정)을 참고하세요. |
| `maxSubtasks` | `8` | 계획 내 하위 작업 수의 상한. 도구 인자는 낮출 수만 있고 높일 수는 없습니다. 하드 상한 16. |
| `maxParallel` | `4` | 동시에 실행되는 하위 작업 수. 도구 인자는 낮출 수만 있습니다. 하드 상한 8. |
| `maxActiveRuns` | `2` | 각 상태 디렉터리의 활성 run 수이며, 그 디렉터리를 공유하는 profile과 호스트를 가로질러 계산합니다. 초과하면 새로 시작한 것은 기본적으로 대기열에 들어가 빈자리를 기다립니다. `superagent_resume`은 쿼터에 포함되지 않으므로 쿼터가 차도 사용할 수 있습니다. 이미 존재하는 일을 끝내는 것일 뿐이기 때문입니다. |
| `maxQueuedRuns` | `5` | 동시에 대기열에서 빈자리를 기다릴 수 있는 run 수. 하드 상한 32. `0`이면 대기열이 꺼지고 `maxActiveRuns`를 넘는 시작은 모두 다시 거부됩니다. |
| `queueTimeoutMinutes` | `30` | 대기 중인 run이 시작되지 못한 채 얼마나 기다리면 실패할지. 그동안 비용은 전혀 들지 않습니다. |
| `queueOnFull` | `true` | `maxActiveRuns`를 넘는 모든 시작을 대기열에 넣도록 합니다. 명시적으로 `queue: true`를 전달한 것만이 아니라 전부입니다. |
| `attempts` | `2` | 각 하위 작업의 시도 횟수. 다 쓰면 실패로 표시됩니다. 일시적으로 보이는 실패(쿼터, 속도 제한, 타임아웃, 5xx)는 2s, 4s, 8s를 차례로 기다렸다가 다시 시도합니다. |
| `deadlineMinutes` | `120` | 벽시계 예산. 만료되면 run은 `partial` 또는 `failed`로 끝납니다. |
| `maxModelCallsPerRun` | `80` | 각 run의 하위 agent 모델 호출 횟수 하드 상한. `0`이면 끕니다. |
| `maxTokensPerRun` | `0` | 각 run의 prompt + completion token 하드 상한. 기본은 꺼져 있고 명시적으로 구성할 때만 활성화됩니다. |
| `pricing` | 비어 있음 | 100만 token당 가격. 키는 사용 로그에 있는 모델 이름(`provider/model`)과 정확히 일치해야 합니다. 모델 라우트는 또한 각 가격에 `capabilities`(예: `planning`, `reasoning`, `coding`, `review`, `summarization`)를 명시적으로 선언해야 합니다. `available`와 `maxContextTokens`를 덧붙일 수 있습니다. 기본 상태에서는 어떤 가격도 없고, 라우트는 후보 없음을 명확히 반환합니다. |
| `resultCapBytes` | `32768` | 각 하위 작업 보고서에 보관하는 바이트 수. |
| `notifyOnComplete` | `true` | 능동 메시지의 총 스위치. 끄면 플러그인이 절대 세션을 깨우지 않습니다. |
| `maxNotificationsPerHour` | `3` | 시간당 허용되는 능동 메시지 수. 상한을 넘는 run은 하나의 요약으로 접힙니다. `0`이면 상한을 없앱니다. |
| `notifyRetries` | `2` | 호스트가 깨우기를 거부할 때의 추가 전달 횟수. 같은 세션의 메시지는 순서대로 전달됩니다. |
| `notifyRetryDelayMs` | `2000` | 위 재시도의 첫 간격. 매번 두 배가 되며 상한은 60s. |
| `autoResumeRounds` | `1` | 실패를 보고하기 전에 "일시적으로 보이는" 실패에 대해 하위 작업을 다시 시도하는 라운드 수. `0`이면 끕니다. |
| `childModelFallback` | 없음 | 이런 재시도(쿼터, 속도 제한, 타임아웃) 때 사용하는 모델. 설정하지 않으면 구성된 라우트를 그대로 씁니다. |
| `injectPollMs` | `250` | 실시간 개입 상태의 폴링 간격(밀리초). 범위 10–1000. |
| `memory` | `true` | run을 가로지르는 노트북. [실행 간 기억](#실행-간-기억)을 참고하세요. |
| `memoryScope` | `default` | scope별로 파일을 나눠 관련 없는 프로젝트가 서로 분리되게 합니다. run의 노트가 여기에 쓰이고, `rules`와 `profile`은 모든 run에 읽혀 들어갑니다. |
| `memoryMaxEntries` | `60` | 압축 임계값: 이 수를 넘게 되는 쓰기는 노트북을 이 개수로 압축합니다(400행 / 128 KB도 하드 상한). |
| `memoryMaxAgeDays` | `30` | 이것보다 오래된 노트는 무시되고 압축 시 정리됩니다. |
| `memoryDigestEntries` | `12` | prompt에 주입되는 노트 수. |
| `memoryDigestChars` | `1600` | 해당 prompt에서 노트 부분의 문자 예산. |
| `memoryUserProfile` | `true` | 작업 간 사용자 프로필(사실, 선호, 결정). 위치는 `<stateDir>/user-memory`. 기본으로 켜져 있고 별도로 저장되고 별도로 읽습니다. [사용자 프로필](#사용자-프로필)을 참고하세요. |
| `repoWiki.enabled` | `true` | 로컬 저장소 ontology와 지식 카드. [저장소 ontology와 RepoWiki](#저장소-ontology와-repowiki)를 참고하세요. |
| `repoWiki.autoContext` | `true` | 작업 실행 전에 현재 작업 공간을 자동 스캔하고 관련 모듈 지식을 planner/worker 컨텍스트에 주입합니다. |
| `repoWiki.maxFiles` | `4000` | 단일 스캔에 포함하는 파일 수 상한. 초과하면 잘림으로 표시됩니다. |
| `repoWiki.maxBytes` | `8388608` | 단일 스캔에 포함하는 총 바이트 상한. |
| `repoWiki.maxDepth` | `8` | 디렉터리 스캔 깊이 상한. |
| `repoWiki.contextChars` | `5000` | 실행 컨텍스트에 주입되는 지식 문자 예산. |
| `keepRuns` | `0` | 마운트 시 이 일수보다 오래된 종료 상태 run을 삭제합니다. `0`이면 전부 보존. |
| `guard` | 켜짐 | worker의 경로 및 명령 정책. 각 항목의 기본값과 그 이유는 [worker 안전 가드레일](#worker-안전-가드레일)을 참고하세요. |
| `audit` | `true` | 추가 전용 감사 추적. 관찰만 할 뿐이며, 꺼도 추적이 없어질 뿐 run의 동작은 바뀌지 않습니다. |
| `policyFile` | 존재 시 `<stateDir>/policy.json` | 권한 정책 파일. 설정하지 않고 파일도 없으면 정책이 없다는 뜻이며, 즉 이전 동작입니다. |
| `auditDir` | `<stateDir>/audit` | `audit.jsonl`과 그 내보내기 파일이 있는 디렉터리. |
| `sources` | 꺼짐 | GitHub / Feishu 소스 연동. 자격 증명은 환경 변수 이름만 씁니다. [소스 연동](#소스-연동)을 참고하세요. |
| `runtime` | 켜짐 | 브라우저 및 데스크톱 런타임 제어. 하위 키와 기본값은 [런타임 제어](#런타임-제어)를 참고하세요. |
| `observability` | 아래 참고 | 선택적인 호스트 관측성 어댑터. 하위 키와 기본값은 아래와 같습니다. |
| `observability.enabled` | `true` | 호스트 OTel, 세션 조회, token 계량 어댑터를 켭니다. 메타데이터만 처리합니다. |
| `observability.serviceName` | `dsh-superagent` | OTel resource 및 scope 이름. |
| `observability.endpoint` | 비어 있음 | OTel 이벤트 내보내기 주소. 비어 있으면 reporter를 만들지 않습니다. |
| `observability.exportSessionLogs` | `false` | 호환용 자리. `true`여도 원본 Session 로그 내보내기를 켜지 않습니다. |
| `mcpMemory` | 아래 참고 | 선택적인 호스트 MCP memory 등록 브리지. 하위 키와 기본값은 아래와 같습니다. |
| `mcpMemory.enabled` | `false` | 호스트 `mcpManager`를 통해 메모리 MCP를 등록합니다. 플러그인은 server를 설치하지 않습니다. |
| `mcpMemory.serverName` | `superagent-memory` | 호스트 등록 이름. 1–32개의 영문자, 숫자, `_` 또는 `-`. |
| `mcpMemory.transport` | `stdio` | `stdio` 또는 `streamable-http`이며, `http`는 후자의 별칭입니다. |
| `mcpMemory.command` | `npx` | stdio 명령. 호스트 환경에 실행 파일이 이미 있어야 하며, 플러그인은 설치를 담당하지 않습니다. |
| `mcpMemory.args` | `["-y", "@modelcontextprotocol/server-memory"]` | stdio 인자 배열. |
| `mcpMemory.env` | `{}` | stdio 환경 변수. 값은 `$NAME` 또는 `{ env: "NAME" }`로 참조할 수 있습니다. |
| `mcpMemory.url` | 비어 있음 | streamable-http의 절대 HTTP(S) 주소. 자격 증명을 내장해서는 안 됩니다. |
| `mcpMemory.headers` | `{}` | streamable-http 요청 헤더. 자격 증명은 환경 변수 참조를 권장합니다. |
| `controlPort` | 꺼짐 | 임베드 인터페이스의 루프백 포트. `0`이면 시스템이 빈 포트를 고릅니다. [docs/embedding.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/embedding.md)를 참고하세요. |
| `workspaceIsolation` | `false` | 각 worker에게 자체 git worktree를 주어 병렬 worker가 서로 덮어쓰지 않게 합니다. [worker별 작업 공간 격리](#worker별-작업-공간-격리)를 참고하세요. |
| `workspaceRoot` | 세션 디렉터리(`workspaceBase` 참고) | `workspaceIsolation`이 켜져 있을 때 worker가 격리되는 저장소. 최소 한 번의 커밋이 있는 git 작업 트리여야 합니다. |
| `workspaceBase` | `session` | 격리의 기준 디렉터리. `session`은 현재 세션의 디렉터리(또는 git이 그것에서 해석해 낸 저장소 루트)를 쓰고, `workspaceRoot`는 같은 디렉터리를 가리킬 때만 적용됩니다. `config`는 이전 동작을 복원해 항상 `workspaceRoot`를 사용합니다. 둘이 일치하지 않으면 status가 `workspace warning`을 출력하고 로그에 설명하며, 조용히 다른 프로젝트로 바꾸지 않습니다. |
| `workspaceProvider` | `local` | `local`은 내장 Git worktree를 사용합니다. `host`는 호스트가 보존하는 worktree 서비스를 명시적으로 사용하며, `workspaceIsolation`을 함께 켜야 하고 `maxParallel=1`을 강제합니다. |
| `workbenchPort` | 꺼짐 | 로컬 작업 공간 패널의 루프백 포트. `0`이면 시스템이 빈 포트를 고릅니다. 패널은 파일을 직접 읽고 쓰며 호스트 API를 거치지 않습니다. |
| `workbenchRoot` | `process.cwd()` | 패널이 탐색하고 편집할 수 있는 디렉터리. 그 밖의 경로는 모두 거부됩니다. |
| `consolePort` | 꺼짐 | 대화 콘솔의 루프백 포트. `0`이면 시스템이 빈 포트를 고릅니다. 호스트의 `sessionController` 서비스가 필요합니다. |
| `consoleRoot` | 먼저 `workbenchRoot`, 다음 호스트 cwd | 콘솔의 대화 세션이 참여하는 디렉터리. |
| `consolePreset` | 호스트 기본값 | 콘솔 세션이 마운트하는 agent preset id. 도구는 이 preset을 따르며 본 플러그인을 따르지 않습니다. |
| `boardPort` | 꺼짐 | 작업 보드의 루프백 포트. `0`이면 시스템이 빈 포트를 고릅니다. 한 페이지에 하위 작업 카드, 대기 인박스, 내장 템플릿을 담습니다. [작업 보드](#작업-보드)를 참고하세요. |
| `boardRoot` | 먼저 `consoleRoot`, 다음 `workbenchRoot` | 보드 자체 대화 세션이 참여하는 디렉터리이며, 템플릿에서 시작한 run의 작업 디렉터리이기도 합니다. |
| `scheduleProvider` | `auto` | `auto`는 완전히 사용 가능한 호스트 Schedule을 우선 사용하고, `local`은 플러그인 타이머를 강제합니다. 호환되지 않는 호스트 계획은 로컬로 폴백합니다. |
| `schedulerTickSeconds` | `30` | 활성 계획이 도달 시각에 이르렀는지 확인하는 빈도(초, 1–3600). 계획이 없기 전에는 아무것도 무장하지 않으므로, 예약 작업이 없는 설치에는 영향이 없습니다. |
| `schedulerHumanPriority` | `true` | 계획 `human_priority`의 기본값: 예약 run이 마지막 빈 동시 실행 자리를 차지할 수 없습니다. |
| `schedulerMaxConsecutiveFailures` | `3` | 연속 실패가 몇 번이면 계획을 자동 일시 중지하고 한 번만 알릴지(1–20). |

### 호스트 통합

다음은 모두 선택적 확장입니다. 필요한 행만 복사하고, 블록 전체를 기본으로 켜지 마세요. 예시의 모델, preset, URL, 환경 변수는 반드시 호스트에 실제로 존재하는 값으로 바꿔야 합니다:

```yaml
- id: superagent
  config:
    reviewerEnabled: true
    reviewerModel: review/model
    reviewerPreset: read-only-review
    observability:
      enabled: true
      endpoint: https://otel.example.test/v1/events
      exportSessionLogs: false
    mcpMemory:
      enabled: true
      transport: streamable-http
      url: https://memory.example.test/mcp
      headers:
        Authorization:
          env: MEMORY_MCP_TOKEN
    scheduleProvider: auto
    workspaceIsolation: true
    workspaceProvider: host
```

- **독립 reviewer:** 기본은 꺼짐. 켜면 성공한 worker 응답마다 독립 하위 agent 호출이 한 번 더 추가되고, 같은 run의 호출 예산에 포함됩니다. `reviewerModel` / `reviewerPreset`는 reviewer에만 영향을 줍니다. `reviewerPreset`은 reviewer를 켤 때 필수이며, reviewer의 도구 집합을 명시적으로 제한해야 합니다. 구성하지 않으면 reviewer를 spawn하지 않고 하위 작업은 `unverified`가 됩니다. 검수 실패, 잘못된 JSON 반환, 검증 불가일 때도 `unverified`가 유지되며 worker를 자동으로 다시 실행하지 않습니다.
- **observability:** 기본은 켜짐. 식별자, 상태, 이벤트 유형, 소요 시간, token 수 등 메타데이터만 내보냅니다. goal, prompt, 보고서, 원본 Session 로그는 OTel로 들어가지 않습니다. `exportSessionLogs`가 `true`여도 이 경계는 바뀌지 않습니다. endpoint가 비어 있으면 이벤트 내보내기만 꺼지고, 호스트가 `sessionQuery` / `tokenMeter`를 제공하면 가벼운 스냅샷은 여전히 생성할 수 있습니다.
- **MCP memory:** 기본은 꺼짐. 호스트 `mcpManager`에만 등록합니다. `stdio`와 `streamable-http`(`http` 별칭)를 지원합니다. stdio는 명령이 미리 설치되어 있어야 하고, HTTP는 URL을 제공해야 합니다. 연결, 프로세스, 등록 정리는 호스트가 소유합니다. 플러그인은 자동 설치하지 않고 server를 스스로 띄우지도 않습니다.
- **스케줄링:** `scheduleProvider: auto`는 완전히 사용 가능한 호스트 Schedule을 우선 사용하고, `local`은 플러그인 타이머를 강제합니다. 호스트를 사용할 수 없거나, 호출이 위임된 하위 agent에서 왔거나, 계획에 budget, Goal 모드 budget, `miss_policy: "none"`, `human_priority: false`가 포함되면 계획은 로컬에 남고 이유를 설명합니다.
- **작업 공간:** `workspaceProvider: host`는 명시적 opt-in이며, `workspaceIsolation: true`와 호스트 `worktrees.create/restore`, `workingDirectory.set`이 필요하고, `maxParallel=1`을 강제합니다. create/restore는 부모 cwd를 잠시 전환한 뒤 복원하며, `<stateDir>/workspace-host.json` 기록은 프로세스 간 잠금 `<stateDir>/workspace-host.json.lock`으로 보호됩니다. resume은 이미 보존된 checkout을 재사용하고, 필요하면 호스트를 통해 복원한 뒤 부모 cwd를 복원합니다. 서비스가 없으면 격리 불가를 명확히 보고하고 디렉터리를 공유하며, 로컬 worktree로 조용히 폴백하지 않습니다.
- **상태와 검증 경계:** `superagent_audit(format: "status")`는 reviewer, observability, MCP memory, Host Schedule, workspace provider 상태를 보여 줍니다. Windows 실제 호스트에서 `sessionQuery`는 사용 가능하고 `tokenPressure`는 `40`을 읽었습니다. OTel endpoint는 구성되지 않아 reporting은 `inactive`였습니다. Host Schedule 생성은 성공했고 ID는 `schedule-08a772e7-1618-4b3f-8515-0480659c8ca0`지만, 이후 계획 실행이 검증되었다는 뜻은 아닙니다. `workspace-write`는 이전에 ACL 때문에 실패했습니다. 임시 `danger-full-access` 호스트로 그 뒤 보존 worktree 생성과 부모 cwd 복원에 성공했습니다. reviewer는 아직 실제 호스트 성공 증거가 없고, MCP memory는 fake/unit 검증만 있으며 타사 server를 띄우지는 않았습니다. 현재 `check-pack`은 77개 파일, 57개 진입점을 커버합니다. 현재 오프라인 테스트 스위트는 747개 항목이며, 다섯 라운드 연속성 결과는 `docs/PROGRESS.md`에 기록되어 있습니다.

### 모델 전환

모델 선택은 코드가 아니라 구성입니다. 기본적으로 하위 agent는 세션의 모델, 즉 profile의 `agent-default-model`을 상속합니다. 하위 agent를 특정 라우트에 고정하려면 두 키를 모두 설정한 뒤 호스트를 재시작하세요:

```yaml
- id: superagent
  config:
    childProvider: dashscope
    childModel: qwen-flash
```

플러그인에는 어떤 모델 id도 컴파일되어 있지 않습니다. API key는 라우트가 지정한 환경 변수에서만 읽으며, 플러그인은 key를 절대 저장하지 않습니다. 기본 profile의 라우트는 `deepseek-official`이고 `DEEPSEEK_API_KEY`를 읽습니다.

### 다른 라우트

위 예시는 profile에 DashScope 라우트가 이미 설치되어 있다고 가정합니다. 그것은 base bundle에 속하지 않습니다. 기본 profile에는 `dashscope` provider가 없고, `DASHSCOPE_API_KEY`만 있다고 해서 생겨나지도 않습니다. 먼저 그 라우트를 설치하고(LLM 플러그인에 관한 harness 문서 참고), `childProvider`에 그 이름을 적으세요.

### 하위 agent의 도구와 재귀

`maxSubagentDepth: 1`은 `maxDepth`로 호스트에 전달되므로, worker는 자신의 하위 agent를 더 만들 수 없습니다. 이 제한은 prompt로 설득하는 것이 아니라 호스트가 강제합니다. 어떤 provider가 이를 못 하면 `superagent_start`가 조용히 무제한으로 돌지 않고 바로 오류로 실패합니다.

`dsh@0.2.2-rc.1`에서는 **강제되는 도구 허용 목록이 없습니다.** 호스트의 subagent 기동 요청에는 도구 필터 필드가 없고, 호스트 자신의 `subagent` 도구도 `toolFilter` 구성을 거부하며 agent preset을 가리킵니다. 따라서 하위 agent 도구 집합을 좁히는 지원되는 방법은 `childPreset`입니다. 전용 preset이 없으면 worker는 세션의 도구를 상속합니다. `superagent_*` 도구는 여전히 그들의 도구 목록에 있지만, run을 관리하는 몇 가지(`superagent_start`, `superagent_resume`, `superagent_cancel`,
`superagent_followup`, `superagent_inject`, `superagent_answer`)는 worker 세션에서 실행되기를 거부합니다. run을 관리할 수 있는 것은 최상위 agent뿐입니다.

### worker별 명령 권한 설정

`workspace-write` 호스트 샌드박스는 파이프 stdio로 자식 프로세스 시작을 거부합니다(`EPERM`). 그래서 `npm test`를 돌려야 하는 worker는 상속 정책 아래에서는 할 수 없고, 이 플러그인도 머신 전체의 샌드박스를 끄지 않습니다. `commandWorkerPermission`은 해당 능력을 선언한 worker에게만 권한을 높입니다:

```yaml
- id: superagent
  config:
    commandWorkerPermission: danger-full-access
```

이렇게 설정하면, 계획 항목에서 `requires`에 명령 능력(`shell`, `bash`, `sh`, `zsh`, `fish`, `terminal`, `pwsh`,
`powershell`, `cmd`, `run_command`, `exec_command`)이 있는 worker는 완전 접근 권한을 얻습니다. planner, aggregator, 검수 판정, 그리고 그런 능력이 없는 worker는 여전히 상속 모드를 유지합니다.

작동 원리, 그리고 이것이 호스트 기능이 아니라 "위임 트릭"인 이유:

- 호스트에는 하위 agent별 권한을 설정하는 필드가 없습니다. 대신 상속 메커니즘이 있습니다. `subagents.startActivation`은 **첫 번째 `await` 전에 동기적으로** 부모 세션의 마지막 `sandbox/mode` 이벤트를 캡처하고, 그 모드를 자식 세션에 시드합니다.
- 조건을 만족하는 worker에게 플러그인은 먼저 부모 세션에 `sandbox/mode:
  danger-full-access`를 덧붙이고, `startActivation`을 호출한 뒤, `finally`에서 이전 모드를 다시 덧붙입니다. 이 전 과정이 같은 동기 tick 안에서 이뤄지며 중간에 `await`가 없습니다. 따라서 동시 호출은 이 임시 오버라이드를 절대 보지 못하고, 자식 세션은 여전히 그것을 캡처합니다.
- 두 단계가 각각 `sandbox/mode` 이벤트 하나를 덧붙입니다. 플러그인은 `permissionPresets.set()`을 절대 쓰지 않습니다. 그 `custom` 상태는 이름으로 복원할 수 없기 때문입니다.
- 그 자식 세션의 승인 정책은 `never`로 고정됩니다. 이는 호스트 자체의 위임 캡처 동작이며, 본 플러그인이 한 것이 아닙니다.
- 각 단계는 `worker.escalate`와 `worker.restore`로 감사 추적에 기록되며, `runId`, `subtaskId`, 이유(선언된 능력)를 포함합니다. `audit`이 꺼져 있으면 감사 행은 쓰지 않지만, 상승 동작 자체는 바뀌지 않습니다.

제한: 이것은 프로세스 내에서 자식 세션이 같은 호스트 프로세스의 부모 세션으로 생성되는 provider(`provider: spawn`)에만 적용됩니다. 업스트림이 캡처 시점을 바꾸거나 위임 상속 자체를 바꾸면, 여기서는 run을 실패시키는 대신 조용히 상속 모드로 돌아갑니다. 또한 부모 세션이 명시적으로 오버라이드하지 않은 경우, 이 임시 이벤트는 "배포 기본 모드"를 부모 로그에 못 박습니다. 그것은 배포 기본값을 기록하는 것이고, 그 기본값이 바뀌기 전까지는 동작이 완전히 동일합니다.

### worker별 작업 공간 격리

병렬 worker는 서로 독립적인 agent지만 기본적으로 작업 디렉터리를 공유합니다. 두 하위 작업이 같은 파일을 고치면 서로 덮어쓰고, 마지막에 쓴 쪽이 이깁니다. `workspaceIsolation`은 각 worker에게 자체 checkout을 줌으로써 이 문제를 해결합니다.

```yaml
- id: superagent
  config:
    workspaceIsolation: true
    workspaceRoot: /home/me/projects/api      # or C:\work\api on Windows
```

**디렉터리 복사가 아니라 git worktree를 쓰는 이유.** 격리의 어려운 절반은 결과를 다시 합치는 일입니다. worktree는 이것을 무료로 제공합니다. 진짜 3방향 병합, 충돌 감지, 양쪽을 ref로 보존, 그리고 사용자가 수동으로 마무리할 명령 한 줄까지. 재귀 복사는 diff3 엔진이 필요하거나(이 패키지에는 그 의존성이 없음) 아니면 메인 checkout을 덮어써야 하는데, 그것이 바로 이 기능이 막으려는 버그입니다. worktree는 객체 저장소와 ignore 규칙도 공유하므로, worker는 완전한 사본이 아니라 실제 저장소를 봅니다. worktree는 호스트 시작 디렉터리 아래 `.superagent/worktrees/<runId>/w<n>`에 놓입니다. 호스트가 저장소 안에서 시작되었다면 그것은 저장소 자체입니다. 호스트의 `workspace-write` 샌드박스는 세션 cwd를 쓰기 가능 경계로 삼으므로, 상태 디렉터리 아래나 호스트가 그 안에서 시작되지 않은 저장소에 두면 checkout의 모든 쓰기가 거부됩니다. 이 worktree 풀에는 자체 `.gitignore`가 있어서, worker의 checkout이 사용자의 다음 커밋에 섞여 들어가지 않고 메인 checkout이 더러워 보이지도 않습니다.

**run 중에 무슨 일이 일어나는가.** 각 worker는 메인 checkout의 `HEAD`에서 생성된
`superagent/<runId>-w<n>` 브랜치를 받습니다. 그 prompt에는 절대 경로가 적혀 있고, 다른 무엇도 건드리지 말고, 브랜치 전환, commit, merge, push를 하지 말라고 지시합니다. worker가 끝나면 run은 그것이 checkout에 남긴 것을 커밋하고(그래서 commit을 잊은 모델도 잃는 것이 없으며, git hook은 건너뛰어 pre-commit hook이 병합을 막지 않게 합니다), 모든 하위 작업이 끝난 뒤 **하나씩** 브랜치를 메인 checkout에 병합합니다.

**병합 충돌 시 무엇을 보게 되는가.** 병합이 중단되고, 메인 checkout은 원래대로 정확히 복원되며, 충돌 표시가 남지 않습니다. 결과는 run에 기록되고 `superagent_status`가 출력합니다:

```
workspace conflict: [2] src/routes.js, src/index.js — branch superagent/20261115T101500-ab12-w2
kept at <repository>/.superagent/worktrees/20261115T101500-ab12/w2; the main checkout was restored, so nothing
was lost. Resolve with: git -C "/home/me/projects/api" merge superagent/20261115T101500-ab12-w2
```

그 run의 깨우기 메시지도 한 줄로 같은 사실을 말합니다. 브랜치 하나라도 메인 checkout으로 합쳐지지 않으면(충돌, 또는 병합 시점에 메인 checkout이 더러움), run은 `completed`를 보고하지 않습니다. `partial`로 강등되고, 인박스에 attention 항목을 써서 브랜치, worktree가 아직 어디에 있는지, 왜 합치지 못했는지, 수동 마무리에 돌릴 명령을 적습니다. 아무것도 버려지지 않습니다. 브랜치와 그 checkout은 당신이 병합하거나 삭제할 때까지 계속 보존됩니다. 다음 두 경우도 조용히 버리지 않고 그대로 보고합니다:

- 병합해야 할 시점에 메인 checkout에 미커밋 변경이 있음 — 모든 브랜치를 병합하지 않습니다. 더러운 트리에 병합하면 당신의 변경과 worker의 변경이 섞이고, 중단 시 잘못된 상태로 복원되기 때문입니다.
- 병합 전에 run이 취소되었거나 deadline에 부딪힘 — 브랜치를 보존하고, resume이 같은 worktree 집합을 재사용합니다.

**기준 디렉터리.** 격리는 기본적으로 현재 세션 디렉터리를 따릅니다(`workspaceBase: "session"`). 즉 샌드박스 경계, 선언된 산출물, 병합 대상이 모두 가리키는 그 디렉터리입니다. `workspaceRoot`는 같은 디렉터리를 가리킬 때만 적용되며, 일치하지 않으면 `superagent_status`가 `workspace warning`을 출력하고 어느 디렉터리를 썼는지 설명하며, 다른 프로젝트에서 조용히 격리하지 않습니다. `workspaceBase: "config"`는 이전 동작을 복원해 항상 `workspaceRoot`를 사용합니다.

**격리할 수 없을 때(로컬 provider).** 기준 디렉터리가 git 작업 트리가 아니거나, `PATH`에 git이 없거나, 저장소에 아직 커밋이 하나도 없으면 run은 실패하지 않습니다. 공유 디렉터리로 돌아가고(즉 이전 동작), `superagent_status`와 알림이 그것을 설명합니다. `workspaceProvider: host`는 호스트 worktree와 workingDirectory 서비스를 대신 조회하며, 서비스가 없으면 마찬가지로 디렉터리를 공유하고 이유를 설명하지만 로컬 provider를 조용히 쓰지는 않습니다:

```
workspace: isolation was requested but is unavailable — /tmp/notes is not a git working tree,
so a per-worker worktree cannot be created; workers shared /tmp/notes, so their edits can
overwrite each other
```

**호스트 provider의 동시성과 상태.** `workspaceProvider: host`는 `maxParallel=1`을 강제합니다. create/restore는 부모 cwd를 잠시 전환한 뒤 복원합니다. `<stateDir>/workspace-host.json`의 보존 기록은 프로세스 간 잠금 `<stateDir>/workspace-host.json.lock`으로 보호됩니다. Windows 실제 `workspace-write` 실행은 이전에 ACL 때문에 실패했습니다. 임시 `danger-full-access` 호스트로 그 뒤 worktree 생성과 부모 cwd 복원에 성공했습니다.

**한계를 솔직히 말하면.** `dsh@0.2.2-rc.1`은 하위 agent에 `cwd` 필드를 제공하지 않으므로, 플러그인은 spawn 시 worker에게 디렉터리를 넘겨줄 수 없습니다. 격리는 prompt 약속에 진짜 브랜치를 더한 것입니다. prompt를 무시하는 worker는 여전히 메인 checkout을 고칠 수 있지만, 그 변경은 어떤 병합 전에도 `git status`에 나타나고 형제 브랜치를 망가뜨리지는 못합니다. 격리를 끄면 동작은 이 옵션이 생기기 전과 완전히 동일합니다.

### worker 안전 가드레일

worker는 세션의 파일 시스템과 자격 증명을 상속하므로, superagent 하위 agent의 모든 도구 호출은 호스트의 `tools/pre-execute` 경로에 걸린 가드레일을 통과합니다(`ctx.tools.guard`가 있으면 그것을 통과). 가드레일은 본 플러그인이 spawn한 하위 agent만 제약하며, 부모 세션은 영향을 받지 않습니다.

```yaml
- id: superagent
  config:
    guard:
      enabled: true
      allowWriteRoots: []        # extra writable roots, absolute or ~-relative
      denyPaths: []              # extra read+write denials
      denyCommands: []           # [{ id, pattern, reason }] extra regex denials
      allowCommands:             # explicit overrides; every use is recorded
        - id: clean-build
          pattern: '^rm -rf build$'
          reason: clean build output
      maxEvents: 50
```

기본값, 그리고 그렇게 설정한 이유:

| 규칙 | 기본값 | 이유 |
| --- | --- | --- |
| 쓰기 가능 루트 | 자식 세션의 작업 디렉터리 + OS 임시 디렉터리 | worker는 자기 작업 공간과 임시 초안 공간 하나가 필요합니다. 그 밖의 모든 것은 작업과 무관하므로 거부합니다. 상태 디렉터리는 **의도적으로** 쓰기 불가입니다. worker가 run 기록이나 보고서를 고쳐 쓸 수 없어야 합니다. |
| 항상 거부(읽기와 쓰기) | `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.netrc`, `~/.npmrc`, `~/.yarnrc`, `~/.pypirc`, `~/.git-credentials`, `~/.docker/config.json`, `~/.kube/config`, `~/.config/gcloud`, `~/.config/gh/hosts.yml`, `~/.azure`, 모든 `.git/config`과 `.git/hooks` | 이것들은 자격 증명 또는 코드 실행 진입점입니다. 작업 공간이 아무리 커도 이것들은 열지 않습니다. |
| 시스템 디렉터리 | 일괄 쓰기 불가(`C:\Windows`, `C:\Program Files`, `C:\ProgramData`, `/etc`, `/usr`, `/bin`, `/boot`, `/dev`, `/System`, `/Library`, …), OS 임시 디렉터리 제외 | 이것들을 읽는 것은 정상입니다(`win.ini`, `/etc/hosts`). 쓰는 것은 개발 작업이 아닙니다. 임시 디렉터리를 예외로 두는 이유는, 서비스 계정의 `%TEMP%`가 `C:\Windows\TEMP` 아래에 있을 수 있고 worker는 여전히 거기에 초안 파일을 쓸 수 있어야 하기 때문입니다. |
| `cmd/recursive-force-delete` | 대상이 `/`, 드라이브 루트, `~`, `.`, `..`, `*`, 쓰기 가능 루트 밖일 때, 또는 그중 하나를 포함할 때 거부 | `rm -rf build`와 `rm -rf node_modules`는 정상이고, `rm -rf /`와 `rm -rf .`는 아닙니다. 모든 `rm -rf`를 일괄 차단하면 일상적인 정리를 못 하게 되므로, 대상을 기준으로 판단합니다. |
| `cmd/disk-format` | `mkfs`, `diskpart`, `wipefs`, `format X:`, `dd of=/dev/sd*` | 절대 개발 동작이 아닙니다. |
| `cmd/system-scheduler` | `schtasks /create`, `Register-ScheduledTask`, `crontab -r`, `systemctl enable\|disable\|mask`, `launchctl load` | 작업 공간 밖에 지속성을 심습니다. |
| `cmd/system-registry` | `HKLM`/`HKCR` 대상 `reg add/delete`, 그리고 모든 `\Run` 키 | 전역 또는 부팅 시 자동 시작 변경. |
| `cmd/system-write` | 대상이 시스템 디렉터리인 리다이렉션 또는 쓰기 cmdlet, `%SystemRoot%`/`$env:SystemRoot` 포함 | 변수 뒤에 숨은 쓰기를 잡습니다. |
| `cmd/permission-nuke` | `chmod -R 777 /`, 재귀 `chown /`, `icacls … /grant Everyone /t` | 머신의 접근 모델을 파괴합니다. |
| `cmd/credential-access` | 위 자격 증명 위치, `id_rsa`, `id_ed25519`, … 를 지목하는 shell 명령 | worker가 key를 읽는 것은 쓰는 것만큼 해롭습니다. |

거부는 조용한 실패가 아니라 실제 도구 오류입니다. worker는
`[guard] blocked <tool>: rule <id> — <reason>. The call did not run.`을 받고, 이벤트도 run에 추가됩니다. `superagent_status`는
`guard: N tool call(s) blocked; M explicit allow(s) recorded (rule ×count)`
를, 그리고 최대 세 개의 차단된 명령을 출력하며, 최종 보고서에는 `## Safety guard` 절이 하나 더 생겨 보존된 모든 이벤트를 나열합니다. `maxEvents`가 목록을 잘라도 카운터는 전체 이벤트를 셉니다.

`allowCommands`는 유일한 예외 통로입니다. 그것은 거부를 이기지만, 매번 적중은 `decision: allowed`로 기록되고 어느 규칙을 덮었는지 명시되므로, 오버라이드 행위가 절대 숨겨지지 않습니다. 자격 증명, `.git` 제어 항목, 시스템 디렉터리에 대한 거부는 덮을 수 없습니다. 작업 공간 밖의 정당한 빌드 디렉터리를 허용하려면 `allowWriteRoots`에 추가하세요. 가드레일은 어휘와 realpath에 기반하므로, 작업 공간 안에서 거부 경로를 가리키는 심볼릭 링크도 그대로 잡힙니다.

가드레일은 도구 인자에 얹힌 정책 계층이며 OS 샌드박스가 아닙니다. 쓰기를 어떤 프로그램에 위임하는 명령(`node build.js`, 컴파일러)은 그 프로그램이 쓸 수 있는 곳이라면 어디든 여전히 쓸 수 있습니다. 그것을 막으려면 호스트 수준 샌드박스가 필요한데, `dsh@0.2.2-rc.1`은 이를 노출하지 않습니다. 가드레일이 막는 것은 직접적인 `write`/`edit`/`apply_patch` 대상, shell 리다이렉션, 그리고 위의 파괴적 명령 유형입니다. 이것이 바로 삐뚤어진 worker가 실제로 일으킬 "실수로 `rm`"과 "`C:\Windows`에 쓰기"를 정확히 커버합니다.

### 비용 상한과 가격

두 개의 하드 예산으로, 병적인 목표가 조용히 돈을 태우기 시작하기 전에 멈춥니다. 둘 다 하위 agent를 spawn하기 전마다 확인하므로, 재시도 루프도 우회하지 못합니다:

```yaml
- id: superagent
  config:
    maxModelCallsPerRun: 40
    maxTokensPerRun: 500000
    pricing:
      deepseek-official/deepseek-flash:
        input: 0.28          # price per 1M uncached prompt tokens (example)
        output: 0.42         # price per 1M completion tokens (example)
        cacheRead: 0.028     # optional; defaults to the input price
        currency: CNY
```

가격 키는 사용 로그의 모델 id와 매칭되며, 그 id가 바로 `provider/model`입니다. `superagent_status`가 `usage:` 행에 그것을 출력하니 거기서 키를 복사하면 됩니다. 먼저 정확히 매칭하고, 안 되면 맨 모델 이름으로 매칭하므로, 정확한 항목이 없어도 `qwen-flash`가 `dashscope/qwen-flash`의 가격을 매길 수 있습니다. 플러그인은 어떤 라우트에도 가격을 내장하지 않습니다. 낡은 가격이 가격 없음보다 나쁘기 때문입니다.

예산이 꼭대기에 닿으면 새 하위 agent를 더 띄우지 않고, abort controller가 아직 도는 것을 멈춥니다. 그래서 비용은 모자에서 멈추고, worker 하나를 더 빨아들이지 않습니다. 이미 완료된 보고서는 여전히 병합됩니다. 하위 작업이 하나라도 완료되면 run은 `partial`로 끝나고, 하나도 없으면 `failed`로 끝납니다(완료하지 못한 하위 작업은 `pending`에 남음). `superagent_resume`은 현재 구성으로 한도를 재구성하고 이미 쓴 부분을 보존합니다. 거기서 계속하는 것이 상한을 올리는 방법이기도 합니다. 실제 호스트에서 `maxModelCallsPerRun`을 2에서 80으로 올린 뒤 2/2에서 멈춘 run을 resume하자, 끝까지 돌았고 이전 비용을 잃지 않았습니다.

자식 세션 로그를 읽을 수 없어도 spawn 한 번은 모델 호출 한 번으로 셉니다. 그래서 호출 예산은 로그 레이아웃이 바뀐 호스트에서도 유효합니다. token 계량은 여전히 로그에 의존하며, 읽을 수 없으면 run이 한 줄
`usage note:`를 출력해 이 숫자들이 하한일 뿐이라고 설명합니다.

비용은 위 표를 바탕으로 추정하며, 내장 추측에서 나오지 않습니다. 나열되지 않은 모델은 `unpriced`로 보고되고 합계에서 제외되므로, 당신이 보는 수치는 항상 하한입니다:

```
cost: at least ¥0.0041 (estimate; no price for haoduo/gpt-6.1-sol)
```

금액은 통화별로 따로 기록되고, 통화를 가로질러 더해지지 않습니다. CNY와 USD 라우트를 함께 쓴 run은 각 통화별 소계를 출력합니다:

```
cost: ¥0.0952 + $0.0248 (estimate; all models priced)
```

같은 규칙이 `superagent_list`의 회계 행, 실시간 `watch`의 푸터, 내보낸 `README.md`, HTML 보고서에 적용됩니다. 혼합 창은 단위가 불분명한 하나의 숫자가 아니라 통화별 숫자를 얻습니다.

## 런타임 제어

플러그인은 브라우저를 구동할 수 있고, Windows에서는 데스크톱도 구동할 수 있습니다. 두 부분 모두 **기본으로 켜져** 있습니다. 브라우저는 기본적으로 headless이고 루프백 주소만 허용하며, 데스크톱은 기본적으로 백그라운드 클릭과 입력을 허용하지만 창을 자동으로 앞으로 가져오지는 않습니다. 모든 동작은 여전히 STOP 스위치, 도메인/프로토콜 제한, 되돌릴 수 없는 작업 확인, 감사를 거칩니다. 여기에는 어떤 npm 의존성도 필요 없습니다. 브라우저는 DevTools 프로토콜을 통해 Node 내장 `WebSocket`으로 대화하고, 데스크톱은 `powershell.exe`와 `user32.dll`로 접근합니다.

```json
{
  "@xiangyixie/teamlead": {
    "runtime": {
      "enabled": true,
      "browser": {
        "headless": true,
        "allowedHosts": ["localhost", "127.0.0.1"],
        "executablePath": null,
        "attachPort": null,
        "userDataDir": null
      },
      "desktop": { "enabled": false, "allowActivation": false }
    }
  }
}
```

`enabled`는 이 계층을 켭니다. `browser.enabled`와 `desktop.enabled`가 어느 절반을 등록할지 결정합니다. 데스크톱은 머신의 어떤 애플리케이션이든 건드릴 수 있으므로 따로 스위치를 둡니다. `allowedHosts`는 루프백 기본값을 대체하며, 앞의 `*.`는 임의의 서브도메인과 매칭됩니다. `stopFile`과 `shotDir`의 기본값은
`<stateDir>/runtime/STOP`와 `<stateDir>/runtime/shots`입니다.

`attachPort`와 `userDataDir`는 "로그인이 필요한 페이지"에 접근하는 두 가지 방식이며, 각각 대가가 다릅니다:

- **`attachPort`**(예: `9222`)는 당신이 `--remote-debugging-port`로 직접 띄운 브라우저를 빌려 씁니다. 요소 열거, 클릭, 입력, 스크린샷이 모두 그 연결을 통해 이뤄지고, 탭은 자기 창 크기를 유지하며, `browser_close`는 그저 연결을 끊을 뿐입니다. 당신의 브라우저를 종료하지 않습니다. 포트가 리스닝 중이 아니면 호출은 실패하며 포트와 시작 명령을 알려 줍니다. 몰래 새 profile로 폴백하는 일은 없습니다. 그 profile이 이미 당신이 쓰는 것들에 로그인되어 있으므로, 모든 동작이 그 권한을 상속합니다.
- **`userDataDir`**은 본 플러그인이 띄우는 브라우저에 전용 profile을 보존합니다. 한 번 로그인하면(QR 코드, SMS, 사이트가 요구하는 무엇이든) 이후 run이 같은 cookie jar를 재사용합니다. 이 디렉터리는 디스크 위의 실제 자격 증명 저장소입니다. 비밀번호 파일을 두고 싶은 곳에 두고, 일상 브라우저의 profile을 가리키지 마세요. `attachPort`가 설정되면 무시됩니다.

기본은 여전히 `%TEMP%/dsh-runtime-profile-*` 아래의 임시 profile이므로, 일반 run은 당신이 일상적으로 쓰는 브라우저의 cookie를 볼 수 없습니다.

### 등록된 도구

| 도구 | 역할 |
| --- | --- |
| `browser_open(url, headless?, width?, height?)` | 새 profile 또는 영속 profile로 브라우저를 띄우거나, `attachPort`를 설정한 경우 당신의 브라우저에 접속합니다. URL을 열고 URL, 제목, 뷰포트, 스크린샷 경로를 반환합니다. 로그인, CAPTCHA, SMS 또는 QR 코드 페이지는 `[attention]`으로 반환됩니다. |
| `browser_elements(text?, role?, limit?)` | 조작 가능한 요소를 안정적인 인덱스, 접근성 이름, 역할, 경계 상자, 뷰포트 내 여부와 함께 나열합니다. 매칭은 보이는 텍스트, ARIA 이름 또는 역할을 기준으로 하며, CSS만으로 판단하지 않습니다. |
| `browser_click(index?, css?, text?, role?, confirm?, screenshot?)` | 요소를 뷰포트로 스크롤하고, 그 중심에 실제 마우스 다운/업을 보낸 뒤 스크린샷을 찍습니다. |
| `browser_type(index?, css?, text?, value, submit?, screenshot?)` | 입력 필드에 포커스하고, 브라우저 입력 파이프라인을 통해 텍스트를 삽입하고, 선택적으로 엔터를 누르며, 페이지의 현재 값을 보고합니다(비밀번호 필드는 가려짐). |
| `browser_screenshot(path?, full_page?)` | 페이지 PNG를 경로, 픽셀 크기, 바이트 크기와 함께. |
| `browser_script(expression, await_promise?)` | 표현식을 평가하고 그 JSON 값을 반환합니다. 읽기용이며 클릭용이 아닙니다. |
| `browser_wait(text?, css?, url_contains?, milliseconds?, timeout_ms?)` | 어떤 조건이나 고정 시간을 기다립니다. |
| `browser_await_human(timeout_ms?, poll_ms?, screenshot?)` | 사람이 로그인, CAPTCHA, SMS, 이중 인증, QR 코드 확인을 끝내기를 기다립니다. 자동화를 계속할 수 있으면 ok를, 아직 기다리는 중이면 `[attention]`을 반환합니다. 스스로 그 검증을 풀지는 않습니다. |
| `browser_close()` | 본 플러그인이 띄운 브라우저를 닫습니다. attach 연결에서는 연결만 끊고, 당신의 브라우저는 계속 돕니다. |
| `desktop_screenshot(window?, path?)` | 전체 데스크톱, 또는 `PrintWindow`로 특정 제목의 창을 캡처합니다(가려진 창도 자기 픽셀을 얻을 수 있음). |
| `desktop_windows(filter?, limit?)` | 보이는 최상위 창: 핸들, 제목, pid, 화면 사각형. |
| `desktop_click(x, y, window?, activate?, right?, confirm?)` | 화면 좌표로 클릭합니다. 기본은 백그라운드이며, 전경 클릭은 `activate`가 필요합니다. |
| `desktop_type(text, window?, activate?)` | 창에 텍스트를 입력하며, 기본은 백그라운드 `WM_CHAR`입니다. |
| `desktop_keys(keys, window?, activate?)` | 명명된 키(`enter`, `tab`, `f5`, `a`, `1` …)를 순서대로 누릅니다. |
| `runtime_status()` | 정지 상태, 등록된 부분, 허용된 host, 브라우저 실행 파일, attach/시작 모드, 세션. |

브라우저와 데스크톱 호출은 매번 기존 감사 추적(`lib/audit.js`)에 한 줄을 쓰며, `source: "runtime"`, 동작, 대상, 판정,
결과, 소요 시간을 담습니다. 게이트에 거부된 동작은
`decision: "deny"` 또는 `"confirm"`와 `result: "blocked"`를 쓰므로, 로그가 거부된 클릭을 성공했다고 말하는 일은 없습니다. 브라우저 행에는 `meta.session`도 붙습니다. 당신이 띄운 브라우저에서 동작이 돌면 `"attach"`(`meta.port`와 재사용한 탭 포함), 본 플러그인이 띄운 브라우저에서 돌면 `"launch"`(`meta.profile`와 `meta.persistentProfile` 포함)입니다. 따라서 추적은 당신의 세션과 일회성 profile을 절대 혼동하지 않습니다. 사람의 개입이 필요한 페이지는 `kind: "attention"`, `decision: "attention"`, `result: "needs-human"`을 씁니다.

### 게이트

- **긴급 정지.** 정지 파일이 존재하는 동안, 또는 `DSH_RUNTIME_STOP=1`이 설정되어 있으면 모든 동작이 거부되고 그 거부가 감사됩니다. 그 파일을 만들면 이 계층이 다음 호출에서 멈추고, 지우면 복구됩니다.
- **탐색.** `http:`와 `https:`만 허용되고, host는 허용 목록 안에 있어야 합니다. `file://`은 거부됩니다. 로컬 파일을 읽을 수 있는 페이지는 작업 공간 가드레일을 우회하기 때문입니다. `javascript:`, `data:`, `chrome:`도 마찬가지로 거부됩니다.
- **업로드.** `browser_click`은 `<input type="file">`을 거부합니다. 뒤따르는 네이티브 파일 선택기를 구동할 수 없고, 그것이 사용자 자신의 파일 시스템까지 내려가기 때문입니다.
- **되돌릴 수 없는 동작.** 라벨에 submit, delete, pay, publish, transfer, 제출, 삭제, 결제 … 가 나타나는 대상은 `confirm: true`가 필요합니다. 없으면 클릭이 일어나지 않고, 감사 행은 `decision: "confirm"`을 기록합니다.
- **사람 검증.** 로그인, CAPTCHA, SMS 인증 코드, 이중 인증 확인, 또는 스캔을 요구하는 페이지는 그 지점에서 동작을 멈추고
  `[attention]`을 반환하여 페이지가 무엇을 요구하는지, 어떻게 인계할지 설명합니다. 검증 내용은 페이지 텍스트에서 읽으므로, 비밀번호 필드는 있지만 로그인이라는 글자가 없는 평범한 설정 페이지를 오판하지 않습니다. 여기서 그 검증을 풀거나 입력하지는 않습니다. 띄운 창이나 attach한 탭에서 사람이 브라우저 안에서 끝내면,
  `browser_await_human`이 그것이 사라질 때까지 폴링하고 run이 계속됩니다. 기다리는 검증은 실패한 run이 아니라 인계입니다.
- **포커스.** 백그라운드 클릭이나 키 입력은 창을 앞으로 가져오지 않습니다. 전경 동작은 `activate: true` **그리고**
  `runtime.desktop.allowActivation: true`가 모두 필요하며, 매 활성화가
  `meta.activated`에 기록됩니다.
- **worker agent.** `browser_*`와 `desktop_*`는 플러그인을 마운트한 세션에 속합니다. 가드레일은 기본적으로 바인딩된 하위 agent가 이 런타임 도구를 호출하는 것을 허용하며(`guard.allowRuntimeTools: true`), 여전히 도메인, 프로토콜, 되돌릴 수 없는 작업 확인, 감사의 제약을 받습니다. false로 두면 부모 세션 전용으로 복원됩니다.

### 의도적으로 하지 못하는 일

- **당신의 로그인 상태를 편하게 빌려 쓰기.** 띄운 브라우저는
  `%TEMP%/dsh-runtime-profile-*` 아래의 새 profile을 받으므로, 당신의 cookie, 저장된 비밀번호, 로그인된 세션은 애초에 거기 없습니다. 인증이 필요한 페이지에 접근하는 것은 명시적인 선택입니다. `--remote-debugging-port`로 직접 띄운 브라우저에 attach하고 `browser.attachPort`를 설정하거나,
  `browser.userDataDir`을 전용 profile로 가리키고 거기서 한 번 로그인하세요. 둘 다 그 권한을 이후의 모든 동작에 사용 가능하게 하고, 둘 다 감사 로그의
  `meta.session`에 나타납니다. attach 포트를 잘못 적으면 설명과 함께 실패하며, 조용히 새 profile을 띄우지 않습니다.
- **당신 대신 사람 검증을 통과하기.** CAPTCHA, SMS 인증 코드, "당신이 사람임을 확인하세요" 중간 페이지, QR 로그인은 모두 동작을 멈추고 사람에게 돌려줍니다. 코드를 대신 입력하거나 스캔하지 않습니다. 당신이 끝내기를 기다린 뒤 run을 계속할 수 있다고 보고합니다.
- **봇 탐지 회피.** 띄운 Chromium은 CDP 특징으로 탐지될 수 있고, 자동화 사이트를 차단하는 곳은 그것도 함께 차단합니다. 여기서는 `navigator.webdriver`를 패치하거나 지문을 위장하지 않습니다.
- **어떤 애플리케이션에든 입력하기.** 백그라운드 `WM_CHAR`는 고전적인 Win32 컨트롤에는 닿습니다. Chromium, Electron, Qt, 그리고 대부분의 게임은 전달된 메시지를 무시합니다. 그것들에는 `activate: true`를 쓰고 포커스 변화를 감수하거나, `browser_*`로 페이지를 구동하세요.
- **좌표를 추측하기.** `desktop_*`는 물리 화면 픽셀을 씁니다. DPI 스케일링이 뒤섞여 있으면 먼저 `desktop_screenshot`을 찍고,
  `desktop_windows`에서 사각형을 읽으세요. 스스로 계산하지 마세요.
- **macOS 또는 Linux 데스크톱 제어.** 데스크톱 절반은 Windows만 지원합니다. 브라우저 절반은 Chromium 계열 바이너리가 있는 어디서든 작동합니다.

저장소에는 바로 돌릴 수 있는 검증 두 개가 들어 있습니다. `node scripts/runtime-demo.mjs`는
로컬 페이지를 띄우고, 버튼을 클릭하고, DOM에서 카운터를 읽어 오고, 입력 필드에 타이핑하고, 되돌릴 수 없는 버튼과 파일 입력에서 거부되고, 정지 스위치를 뒤집고, 감사 행과 스크린샷 경로를 출력합니다.
`node scripts/runtime-desktop-demo.mjs`는 활성화되지 않은 테스트 창을 열고, 거기에 클릭과 텍스트를 전달하고, 대상 프로세스 자체의 상태 파일로 둘을 검증하고,
그 창을 캡처합니다.

## 도구

목표에 독립적으로 전달할 수 있는 산출물이 두 개 이상 있거나, "A를 먼저 해야 B를 할 수 있다"는 선행 의존성이 있으면 `superagent_start`를 쓰고, 호스트 내장 `subagent`로 직접 오케스트레이션하지 마세요. 오직 run만이 계획, 병렬 타이밍, 병합 보고서를 남깁니다. 각 세션 시작 시 같은 뜻의 짧은 안내를 한 번만 받으며(더 이상 매 turn 반복하지 않음), 하위 세션은 받지 않습니다. 단일 동작(한 번의 조회, 한 번의 편집, 한 개의 명령, 한 단락의 짧은 텍스트)에는 run을 띄울 필요 없이 바로 하세요.

기본적으로 흔히 쓰는 8개 도구만 선언되어(`superagent_start` / `status` / `list` / `cancel` / `resume` / `followup` / `answer` / `help`), 매 요청에 고정으로 실리는 도구 설명이 작습니다. 장기 목표, 예약 작업, 실시간 개입, run 간 노트, 저장소 ontology, 템플릿, 감사 이 7개 도구는 필요할 때 펼칩니다. `superagent_help`를 한 번 호출하면 다음 단계에서 자동으로 도구 목록에 나타나고, 이 세션 동안 계속 사용할 수 있습니다.

- `superagent_help()`는 나머지 7개 온디맨드 도구와 각각의 적용 상황을 나열하고, 이 세션에 대해 그것들을 펼칩니다. 예약, 장기 목표, 기억, 저장소 지식, 템플릿, 감사, 실시간 개입이 필요하면 먼저 호출하세요.
- `superagent_start(goal, mode?, queue?, max_subtasks?, max_parallel?, deadline_minutes?, allow_duplicate?, wait_seconds?)`
  run을 하나 시작하고 즉시 run id를 반환합니다. `mode: "direct"`는 하나의 worker가 이 goal을 직접 실행하게 하며, planner도 aggregator도 없이 그 worker의 응답을 그대로 보고서로 반환합니다. 한 번으로 완결되는 조회, 수정, 검색, 짧은 글쓰기에 적합하고, 병렬로 쪼갤 수 있는 목표에는 적합하지 않습니다. 기본 `mode: "planned"`는 완전한 planner → worker → 병합 보고서 흐름을 탑니다. 계획의 하위 작업은 다른 하위 작업을 `dependsOn`으로 선언할 수 있습니다. 의존하는 쪽은 그것을 기다리고, 자신의 prompt에서 그 보고서를 받으며, 서로 독립적인 하위 작업은 여전히 병렬입니다. 의존이 순환하면 작업이 시작되기 전에 계획 전체가 무효화되고, 계획이 한 번도 선언하지 않은 작업에 의존하면 이유와 함께 건너뜁니다. 두 모드는 동일한 run 기록, 쿼터, deadline, 취소, 사용 계량을 산출합니다. `goal_mode: true`는 검수 단계를 하나 추가하고, 실패한 라운드에서 다시 계획합니다. [Goal 모드](#goal-모드)를 참고하세요.
  `queue: true`는 `maxActiveRuns`가 가득 찼을 때 시작을 실패 대신 빈자리 대기로 바꿉니다. `status: "queued"`와
  `queue.position` / `queue.of`를 반환하고, 어떤 활성 run이 끝나면 자동으로 시작되며, 빈자리를 얻지 못하면
  `queueTimeoutMinutes` 이후 실패합니다. 최대 `maxQueuedRuns`개가 대기하며, 대기 중인 run은 기다리는 동안 `maxActiveRuns`에 포함되지 않고, 취소하면 대기열에서 깔끔하게 제거됩니다. 같은 세션의 활성 run이 이미 커버하는 goal을 시작하면 그 run id를 반환하고
  `deduped: true`로 표시하며, 두 번째 계획에 돈을 쓰지 않습니다. 비교 전에 앞뒤 공백을 제거하고, 연속 공백을 접고, 대소문자를 무시하며, 검사는 goal 기준으로 명명된 claim 잠금 아래에서 이뤄지고 상태 디렉터리에 남으므로, 그 디렉터리를 공유하는 두 프로세스도 run을 하나만 시작합니다. 매칭은 세션별인데, 두 세션이 동시에 같은 일반화된 goal을 원하는 것은 합당하기 때문입니다.
  `allow_duplicate: true`는 하나 더 띄울 수 있습니다. 종료된 run은 같은 goal이 다시 시작되는 것을 절대 막지 않습니다. `wait_seconds`는 종료 상태까지 블록하고 결과에 `deduped` 표시를 보존합니다.
- `superagent_status(run_id, wait_seconds?)`는 상태, 마일스톤,
  각 하위 작업의 결과, 실측 token 사용량, 추정 비용, 보고서 파일 경로, 최종 보고서를 반환합니다.
- `superagent_list(limit?)`는 run을 최신순으로 나열하고, 상태 디렉터리의 파일 수와 크기를 제공합니다.
- `superagent_cancel(run_id)`는 run을 중지하며, 어느 프로세스에서든 호출할 수 있습니다. 아래 참고.
- `superagent_resume(run_id, wait_seconds?, force?)`는 `interrupted`,
  `failed`, `partial`, `cancelled` 상태 run을 계속합니다. 완료된 하위 작업은 보존됩니다. worker는 무엇이 실패했는지 통보받고, 이전 시도가 이미 한 일을 확인하라고 요구받습니다. 그 run을 시작한 세션만 resume할 수 있습니다. resume은
  `maxActiveRuns`에 포함되지 않으므로 쿼터가 차도 쓸 수 있습니다. `force`는 여전히 받아들이지만 더 이상 필요하지 않습니다. `completed` run은 completed로 유지되며, 단 한 번도 어떤 prompt에도 들어가지 않은 답을 보유한 경우는 예외입니다. 그때 resume이 그것을 다시 열지 않으면 그 결정은 방치되게 됩니다.
- `superagent_followup(run_id, message)`는 이미 실행 중인 run에 지시를 추가하며, 별도의 run을 띄우지 않습니다. 이 도구는 명확히 "다음 prompt에 적용"입니다. 지시는 run에 쌓이고, 다음에 그것을 위해 구성되는 prompt가 지시를 담습니다. 다음 worker의 spawn 또는 집계 중 먼저 오는 쪽입니다. 이미 실행 중이거나 완료된 하위 작업은 자기 결과를 보존하며 절대 보지 못합니다. 응답은 이 경계를 지목하고, status도 같은 것을 보여 줍니다. 마지막 경계 이후에 도착한 지시는 전달된 것처럼 보이지 않고
  `never took effect`로 기록됩니다. 일시 중지된 run
  (`interrupted`, `failed`, `partial`, `cancelled`)은 이 지시를 다음 라운드로 보존해 resume 시 시작합니다. `completed` run은 그것을 거부합니다. 다른 프로세스에 속한 run은 거부됩니다. 그 owner의 다음 저장이 덮어쓰기 때문입니다. 그 run을 시작한 세션만 넣을 수 있습니다. 지금 돌고 있는 worker가 즉시 지시를 읽어야 한다면
  `superagent_inject`를 쓰세요.
- `superagent_inject(run_id, message, subtask_index?, wait_seconds?)`는 지시를 지금 실행 중인 worker에게 전달합니다. 호스트의 실시간 안내 채널(`subagents.sendMessage`, 즉 agent 루프가 다음 pre-step에서 비우는 바로 그 인박스)을 사용하므로, 메시지는 하위 agent의 다음 모델 요청의 일부가 됩니다. 이미 날아가고 있는 모델 호출을 방해하지는 않습니다. 지연은 현재 그 단계의 남은 부분(그 모델 응답에 그 도구 배치를 더한 것)입니다. 마무리하기로 이미 정한 살아 있는 하위 agent는 그것을 읽기 위해 라운드를 한 번 더 돌므로, 취소되지 않은 하위 agent는 그것을 소비합니다. 응답은 수락부터 하위 agent의 다음 요청까지 실측 지연을 보고하고, 하위 agent가 취소되거나
  해제되거나 다른 경계 전에 끝나면 메시지를 `missed`(delivered 아님)로 표시합니다. 실제
  `dsh@0.2.2-rc.1` 호스트에서 실측한 최악의 경우: 하위 agent 단계가 8 s일 때 **6978 ms**, 단계가 4 s일 때 **2986 ms**입니다. 즉 상한은 단계를 따라가며, 플러그인을 따라가지 않습니다. 호스트가 실시간 채널을 노출하지 않으면, 도구는 followup 대기열로 퇴화하고 응답에 설명하며, 그런 경우를 절대 실시간이라고 부르지 않습니다.
- `superagent_answer(run_id, attention_id?, answer, wait_seconds?)`는 구조화된 attention 항목에 답하여 run이 그 결정을 안고 계속하게 합니다. 활성 run은 다음 경계에서 답을 적용합니다. 종료된 run은 다시 열리고 집계만 다시 실행하며, 이번 prompt에 답을 담으므로 보고서가 그 결정을 반영하고, 사용자가 별도 run을 띄우지 않아도 됩니다.
  동시에 여러 질문이 있으면 `attention_id`가 필수입니다. 답은 배열 위치가 아니라 id로 매칭됩니다. 한 번도 묻지 않은 id, 이미 답한 질문, 이후 resume으로 퇴역한 질문은 모두 거부되며, 답변 텍스트가 정확히 다른 질문의 선택지이면 추측하지 않고 그 id를 지목합니다.
- `superagent_memory(action, key?, kind?, text?, scope?, query?, tags?, limit?)`
  노트북의 노트를 나열, 검색, 추가, 정정 또는 망각합니다. 이미 존재하는 key를 `set`하면 이전 것을 대체하고, `forget`은 그것을 철회합니다. `scope`는 `rules`
  (프로젝트 규칙), `profile`(사용자 선호), 또는 run scope를 가리킵니다. `search`는
  `query`(현재 goal이 효과적임) 및/또는 정확한 `tags`로 노트의 순위를 매기므로, 관련 있는 오래된 노트도 찾을 수 있고 최신 몇 개만 나열되지 않습니다. 노트는 설정 시 `tags`를 가질 수 있습니다. 이 도구는 증분적입니다. 나머지 열네 개 도구의 인자와 출력은 바뀌지 않습니다.
- `superagent_repo_wiki(action, project_path?, path?, query?, source_path?, target_path?, kind?, reason?)`
  로컬 저장소 ontology를 생성, 조회 또는 질의합니다. `action`은 `generate`, `status`, `list`, `read`, `query`, `link`, `unlink`를 지원합니다. `project_path`를 넘기지 않으면 현재 세션 작업 공간을 사용합니다. 지식 카드와 모듈 관계에는 실제 파일 행 번호 출처가 붙습니다. 자세한 내용은 [저장소 ontology와 RepoWiki](#저장소-ontology와-repowiki)를 참고하세요.
- `superagent_template(action, id?, params?, template?, limit?)`는 워크플로 템플릿을 나열, 표시, 펼치기, 저장 또는 삭제합니다. 템플릿은 필수 인자, 적용 상황과 부적용 상황을 지닌 고정된 goal 뼈대입니다. `expand`는 평범한 goal 문자열을 반환하고, `superagent_start`는 손으로 친 goal과 똑같이 계획합니다. 누락되거나 빈 인자는 기본값을 쓰지 않고 이름으로 거부됩니다. 템플릿은 한도, 예산, 모드, 오버라이드를 설정할 수 없으므로, 템플릿을 써도 run의 권한이 절대 커지지 않습니다. 내장 id는 읽기 전용이며, 사용자 정의 템플릿은 상태 디렉터리의 템플릿 디렉터리에 있고, 그곳의 실패는 기록되지만 run 도구를 무력화하지는 않습니다.
- `superagent_schedule(action, id?, name?, goal?, template_id?, params?, cron?,
  every_minutes?, timezone?, miss_policy?, goal_mode?, acceptance?, max_rounds?,
  max_wall_clock_minutes?, no_progress_rounds?, budget?, human_priority?)`는 예약 계획을 생성, 나열, 일시 중지, 재개, 삭제 또는 즉시 실행합니다. 계획은 goal(또는 펼친 템플릿), 하나의 시계, 자체 한도를 저장하며, 호스트 재시작을 가로질러 살아남고, 아무도 수동으로 시작하지 않은 run을 띄웁니다. 계획이 없기 전에는 아무것도 무장하지 않습니다. [예약 실행](#예약-실행)을 참고하세요.
- `superagent_goal(action, goal_id?, goal?, phases?, cwd?, budget?, phase_budget?,
  max_parallel_phases?, max_attempts_per_phase?, auto_resume?, decision_id?, answer?,
  note?, limit?)`는 자연어 목표를 의존 관계가 있는 단계로 쪼갭니다. 각 단계는 평범한 run이며
  `max_parallel_phases`에 따라 병렬로 진행되고, 호스트 재시작을 가로질러 잃지 않습니다. `create`는 `phases`가 주어지지 않으면 direct run 한 번으로 단계를 먼저 쪼갭니다. `status`/`list`는 단계 상태, run id, 사용량, 대기 결정 항목을 제공하고, `answer`는 단계 소진, 검수 증거 충돌, 정체 결정을 정산하며, `pause`/`resume`/`cancel`은 목표 전체를 관리합니다. 단계 예산은 목표 잔여 한도로 좁혀지고, 목표 예산은 모든 단계, 재시도, 단계 분할 run을 합산합니다. 그것은 run을 대체하지 않고 확장합니다. planner, 하위 작업 의존 그래프, 예산, attention, 영속화, resume은 여전히 같은 체계입니다. [docs/LONG-GOAL.md](docs/LONG-GOAL.md)를 참고하세요.
- `superagent_audit(run_id?, subtask_id?, kind?, decision?, result?, target?,
  since?, until?, limit?, order?, format?, out_path?)`는 감사 추적을 읽고 매칭 이벤트를 JSONL 또는 CSV로 내보냅니다. `format: "status"`는 호스트 통합 상태를 반환하고, `run_id`를 넘기면 해당 세션의 가벼운 observability 스냅샷을 덧붙입니다. [권한과 감사](#권한과-감사)를 참고하세요.


## Goal 모드

일반 run은 하위 작업이 끝나면 끝납니다. 이것은 "목표를 달성했다"와 같은 것이 아니며, 계획이 이미 깨진 빌드 위에서 성공을 보고할 수도 있습니다. Goal 모드는 선택적으로 켜며(`superagent_start` 또는 `superagent_schedule`에서 `goal_mode: true` 설정), 독립적인 검수 단계를 추가하고, 각 조건이 모두 통과하거나 어떤 하드 스톱이 사람이 결정해야 한다고 말할 때까지 run을 계속 돌립니다.

- **검수 조건.** `acceptance`는 필수이며, `{id?, text, check?}`의 목록입니다.
  `{"type":"command","command":"npm test"}` 또는 `{"type":"file","path":"dist/app.js"}` 같은 `check`는 플러그인 자신이 실행하므로, 그 판정은 실제 종료 코드나 실제로 존재하는 파일에 근거하며, 모델의 주장에 절대 근거하지 않습니다. check가 없는 조건은 또 다른 검수 모델이 판정하고, `superagent_status`는 각 판정의 출처를 명시합니다. 최대 12개 조건을 받습니다. 더 긴 목록은 목표 자체가 잘 틀이 잡히지 않았다는 뜻이며, 그것은 체크리스트가 아닙니다.
- **라운드.** 실패한 라운드는 같은 작업을 반복하지 않습니다. 다음 라운드의 계획은 무엇이 실패했는지, 왜 실패했는지를 받습니다.
  `max_rounds`(기본 5, 최대 20),
  `max_wall_clock_minutes`(기본 60), `no_progress_rounds`(기본 2)가 경계를 정합니다. 검수에 기계 검사가 붙어 있을 때, 파일을 하나도 바꾸지 않은 라운드는 돈을 한 라운드 더 쓰지 않고 즉시 멈춥니다.
- **하드 스톱.** 루프는 영원히 돌지 않고 이유와 함께 멈춥니다. 라운드 상한, 벽시계, run의 deadline, 예산 스톱, 미해결 attention 항목, 두 라운드의 완전히 동일한 실패, 또는 어떤 라운드가 진전을 이룰 수 없음입니다. 정지 보고서는 각 조건과 마지막 결과, 그리고 무엇을 시도했는지 나열합니다.
- **알림.** goal이 달성되거나 루프가 멈출 때만 한 번 알립니다. 라운드 사이에는 알리지 않습니다. run 기록, 상태 행, 보고서 모두 라운드 수와 각 조건의 판정을 담습니다.

Goal 모드는 기본으로 꺼져 있고, 자체 도구를 추가하지 않으며, `goal_mode: true`가 없는 어떤 run도 바꾸지 않습니다.

## 예약 실행

`superagent_schedule`은 계획, 즉 goal에 시계를 더한 것을 저장하고, 아무도 `superagent_start`를 호출하지 않은 상태에서 그것을 시작합니다. 예약 run은 평범한 run입니다. 같은 planner, 같은 쿼터, 같은 예산, 취소, 사용 계량, 보고서, 상태입니다. 스케줄러는 오케스트레이터의 시계 모양 호출자일 뿐, 두 번째 run 엔진이 아닙니다.

```text
superagent_schedule(action: "create", name: "nightly audit",
  goal: "Audit yesterday's error logs and list anything new",
  cron: "0 3 * * *", timezone: "Asia/Shanghai",
  budget: { max_total_runs: 30, max_total_tokens: 5000000 })
```

동작은 `create`, `list`, `pause`, `resume`, `delete`, `run-now`입니다.
`run-now`는 즉시 실행을 한 번 시작하지만 다음 계획 창을 옮기지 않습니다. 계획은 리터럴 `goal` 대신 `template_id`와 `params`를 쓸 수 있으며, 템플릿은 생성 시 펼쳐지므로 이후 템플릿을 편집해도 기존 계획이 조용히 바뀌지 않습니다.

계획은 시계(`cron` 또는 `every_minutes`, 그리고 `timezone`), goal,
선택적 `mode` / `goal_mode`와 acceptance, 자체 `budget`, 그리고
`human_priority`를 저장합니다. 로컬 provider를 쓸 때 계획은 상태 디렉터리 아래 `schedules.json`에 영속화되고 마운트 시 다시 로드됩니다. 로컬 계획이 최소 하나 있을 때만 플러그인 타이머가 시작됩니다. `scheduleProvider: auto`에서는 호환되는 계획을 호스트 Schedule이 저장하고 전달하며, 로컬 계획 파일을 쓰지 않고 플러그인 타이머를 무장하지도 않습니다. 아래의 놓친 창, 예산, 인적 우선순위 설명은 로컬 계획에 적용되며, 호스트 작업은 호스트 정책을 따릅니다.

### 놓친 창

호스트가 다운된 동안 도달한 창은 **전부** 재생되지 않습니다. 기본 정책 `miss_policy: "latest"`는 가장 최근에 놓친 창 하나만 실행하고, 다른 각 도달 창은 `missed`로 기록하며 계획 시각과 이유(그때 호스트가 돌고 있지 않았음)를 붙입니다. 그 뒤 계획은 정상 격자에서 다음 창으로 진행합니다. 최신 창을 실행하는 run은 따라잡기이며 계획이 이를 명시합니다. `totalRuns`가 그것을 세고, `catchUpRuns`는 몇 번이 따라잡기였는지 기록하며, `started` 이력 항목은 어느 창이었는지, 그것이 몇 개의 놓친 창을 대표하는지 적습니다. `miss_policy: "none"`은 호스트 다운 중의 모든 도달 창을 건너뛰고 개수를 기록하며, 다음 계획 창에서 재개합니다. 따라잡기 작업은 유계이므로, 한 달 동안 꺼져 있던 노트북이 수천 개의 run을 쏟아내지 않습니다.

이 카운터들은 의도적으로 분리되어 있습니다. `missedRuns`는 한 번도 실행되지 않은 창 수, `catchUpRuns`는 늦게 실행된 횟수, `skippedRuns`는 이전 run이 아직 활성이라 건너뛴 횟수입니다. `list`는 셋 다 출력합니다.

계획은 자기 자신과도 겹치지 않습니다. 새 창이 도달했을 때 이전 실행이 아직 활성이면 그 창은 시작되지 않고
`skipped: previous run still active`로 기록됩니다. 다음 창은 정상적으로 평가됩니다.

### 완료에는 산출물이 필요

worker가 자신의 턴을 `completed`로 끝내는 것 자체는 하위 작업 완료와 같지 않습니다. 하위 작업이 `deliverables`(파일 경로, 자신의 작업 디렉터리 기준)를 선언하면, 나열된 모든 파일이 존재하고, 파일이며, 비어 있지 않아야만 하위 작업이 인정됩니다. 파일을 선언하지 않으면 응답 텍스트가 산출물이므로, 빈 응답이나 공백만 있는 응답은
`empty deliverable: ...`로 거부되고, 하위 작업은 다른 미완료 시도와 마찬가지로 재시도되거나 실패합니다. 보고서가 아무것도 남지 않을 정도로 깎인 run은
`partial`로 기록되고 결코 `completed`가 되지 않으므로, 예약 작업이 빈 결과로 성공을 보고할 수 없습니다.

### 쿼터와 인적 우선순위

예약 run은 수동 run과 `maxActiveRuns`를 공유합니다.
`human_priority: true`(기본값, `schedulerHumanPriority`로도 구성 가능)이면 예약 run이 마지막 빈자리를 차지할 수 없습니다. 빈자리가 하나만 남으면 다음 tick을 기다리고, `superagent_start`를 막지 않습니다. 예약 run은 대기열에도 절대 들어가지 않으므로, 사람의
`superagent_start(..., queue: true)`는 타이머 때문에 절대 밀리지 않습니다. 쿼터가 가득 차면 도달한 창은 도달 상태로 유지되고 이후 tick에서 재시도되며, 그동안 비용은 전혀 들지 않습니다.

### 예산과 실패

`budget.max_model_calls` / `max_tokens`는 단일 실행을 제한합니다.
`budget.max_total_model_calls` / `max_total_tokens` / `max_total_runs`는 계획이 여러 실행에 걸쳐 쓰는 총량을 제한합니다. 계획 총량에 도달하면 계획을 일시 중지하고 이유를 계획과 그 run 보고서에 기록하며, 단일 run 상한에 도달하면 수동 run과 같은 방식으로 그 실행을 끝냅니다.

실패한 실행은 매번 재시도할 때마다 알리지 않습니다. 첫 실패는 한 번만 보고하고,
`schedulerMaxConsecutiveFailures`(기본 3)번 연속 실패하면 계획을 일시 중지하고 이번 한 번만 보고합니다. 성공은 카운트를 재설정합니다. 그 외에 알림은 다음으로 제한됩니다. 목표 달성, 예산 소진, 또는 어떤 run이 결정을 필요로 함. 마일스톤과 일반 진행은
`list` / `status`에 남고 세션을 절대 깨우지 않습니다.

### Cron 지원

Cron 파싱은 내장되어 있고 의존성이 없습니다. 지원: 표준 다섯 필드(분 시 일 월 요일), `*`, `*/n`, 범위
(`1-5`), 목록(`1,15,30`), 월과 요일 이름(`JAN`, `MON-FRI`), 그리고 일요일을 `0`
또는 `7`로 쓰는 것. 일과 요일이 동시에 나타나면 고전 cron 방식대로 OR로 처리합니다.

지원하지 않으며 생성 시 오류가 난 필드 번호로 거부됩니다. 초, 연도 필드, `@daily` 같은 매크로, 그리고 `L`, `W`, `#`, `?`
확장. 여섯 필드 표현식은 "field 1 is not a minute"로 거부되고, 재해석되지 않습니다. 시간대는 IANA 이름을 쓰며, 항상 표현식이 작성된 시간대 기준으로 평가되고 호스트 시간대 기준으로는 절대 평가하지 않습니다. 봄 DST 점프에서 존재하지 않는 시간은 건너뛰고, 가을의 모호한 시간은 더 이른 오프셋을 사용합니다.

### 계획이 호스트에 요구하는 것

각 계획은 그것을 만든 세션(또는 명시적
`session_id`)에 속하며, 이 owner는 **매 창마다** 해석되고 한 번만 캡처되지 않습니다. 세션이 살아 있으면 바로 씁니다. 호스트 재시작 후 플러그인은 호스트에 영속 세션 복원(`agents.resume`, 또는 그것만 있을 때 Host Session API)을 요청합니다. 세션이 삭제되었으면 대체자를 만들고 계획은 새 id를 채택합니다(`owner-recovered`로 기록). 따라서 계획은 원래 프로세스나 원래 대화가 열려 있지 않아도 재시작을 가로질러 살아남습니다.

호스트가 세션 복원이나 생성 경로를 전혀 제공하지 않으면, 이 제한은 사후에 일시 중지로 발견되는 것이 아니라 `create` 시점에 기록됩니다. 응답에 경고가 붙고 계획은
`requires a resident session`으로 표시됩니다. 창이 살아 있는 owner를 찾지 못하면 `blocked`로 기록되고 한 번만 알리며, 계획은 활성으로 유지됩니다. 세 창이 지나도 조용히 일시 중지되지 않습니다.

처음 `create` 이전에는 아무것도 실행되지 않고 아무것도 쓰이지 않습니다. 계획이 없는 설치는 이 도구가 생기기 전과 완전히 동일하게 동작합니다.

## 진행, 결정, 산출물

- **계획의 정직성.** worker가 시작되기 전에 planner는 구체적 대상으로 매핑할 수 없는 것을 지목합니다. 모호한 표현은 `ambiguities`로, 오직 사용자만 답할 수 있는 질문은 `needsInput`으로 들어가므로, run은 그럴듯한 이름을 지어내는 대신 멈추고 묻습니다. planner가 실제로 내린 모든 가정은 그 하위 작업에 기록되고(`assumptions`) status와 보고서에 출력되므로, 추측은 조용하지 않고 가시적입니다. 질문이 한꺼번에 도착하는 계획은 점적식 프롬프트의 연속이 아니라 하나의 결정 지점입니다.
- **능력 사전 점검.** 하위 작업은 `requires`(`shell`,
  `net.http`, `browser`, `gui`, `desktop`, `git`, `gh`)를 선언할 수 있습니다. 호스트는 어떤 worker든 spawn하기 전에 그 목록을 이 세션이 실제로 가진 도구와 비교합니다. 능력이 빠진 하위 작업은 `blocked`가 되고, 어떤 능력이 빠졌는지, 무엇이 그것을 활성화할 수 있는지 적습니다. 그것은 결코 시작되지 않고 성공으로 계산되지 않으며, 그 하류의 모든 것은 이 이유로 건너뜁니다. 호스트가 자기 도구를 나열할 수 없으면 사전 점검은 `unavailable`로 기록하고 아무것도 막지 않으며, 목록을 추측하지 않습니다.
- **마일스톤.** 각 run은 `plan_ready`, `running`, `aggregating`, `settled`와 타임스탬프를 기록하고, `superagent_status`에 표시됩니다. 그것들은 능동 메시지를 절대 만들지 않습니다. 진행은 가시적으로 유지되지만 소음이 되지 않습니다.
- **Attention.** worker 또는 aggregator는 펜스된 `attention`
  블록을 덧붙여 오직 사용자만 답할 수 있는 질문을 제기할 수 있습니다. 그것은 보고서에서 제거되고 run에 `attention.items`로 존재하며, status에 `needs your decision:`으로 표시되고, run 종료 시 알림을 선두합니다. 각 항목은 run의 카운터에서 안정적인 id(`q1`, `q2`, …)를 받으므로, 같은 질문이 여러 번의 저장과 resume 사이에서 같은 의미를 가집니다. 질문, 선택지, 이유는 한 줄로 접히고 각각 500 / 200 / 300자로 제한되므로, 이 블록이 위조된 상태 행이나 알림 행을 주입할 수 없습니다. 유효한 JSON이 아니거나 질문이 없는 블록은 보고서에 남고, status는 요청을 숨기는 대신
  `attention: <reason>`을 출력합니다.
- **답변.** `superagent_answer`는 항목에 결정을 기록해 run을 계속하게 합니다. 활성 run은 그것을 다음 prompt로 가져가고, 종료 상태 run은 답을 안고 집계를 다시 실행하기 위해 다시 열립니다. resume이 질문을 퇴역시킬 때, 그것은 삭제되지 않고 보관됩니다. 이것이 늦은 답변이 현재 아무 질문에나 붙는 대신 `expired at <time>`으로 거부되게 하는 바로 그 이유입니다.
- **run 중의 지시.** 두 경계를 구분해 유지합니다.
  `superagent_followup`은 대화 로그에 덧붙이고, run을 위해 구성되는 다음 prompt가 그것을 담습니다. 각 지시는 어떤 prompt가 처음 그것을 담을 때 `appliedAt` /
  `appliedAtStage`를 기록하고, run이 먼저 확정되면 `missedAt`을 기록합니다. `superagent_inject`는 살아 있는 하위 agent의 인박스를 안내하고 그 다음 pre-step에서 청구됩니다. 영수증은 수락부터 그 청구까지의 `latencyMs`를 기록하거나, 하위 agent가 먼저 떠나면 `missedReason`을 기록합니다. Status는 둘 다 출력하므로, 대기 중인 지시와 실시간 지시가 절대 혼동되지 않습니다.
- **보고서 파일.** 종료 상태 run은 보고서를
  `<stateDir>/reports/<runId>.md`에 원자적 이름 변경으로 쓰므로, 결과에는 열거나 첨부할 수 있는 경로가 있습니다. 그 디렉터리에는 내용이 `*`인 `.gitignore`가 있고, 경로는 `run.artifacts`에 기록되며 status에 표시됩니다.
- **하위 작업 간 의존.** planner는 하위 작업에 id와
  `dependsOn` 목록을 줄 수 있습니다. 의존하는 쪽은 그래서 시작하지 않고 기다리며(`waiting`), 그 prompt는 완료된 의존 대상의 보고서를 담습니다. 서로 독립적인 하위 작업은 여전히 병렬입니다. 알 수 없는 참조는 이유와 함께 `skipped`이고, 실패는 하류의 모든 것을 완료로 보고하는 대신 건너뛰며, 순환은 어떤 하위 작업도 시작되기 전에 계획을 무효화합니다. Status와 보고서는 대기와 실행을 분리해 보여 줍니다.

## 권한과 감사

run 주위에는 서로 독립적인 두 계층이 있습니다. **정책**은 어떤 동작이 일어날 수 있는지 결정하고, **감사 추적**은 무엇이 결정되었고 그 뒤에 무엇이 일어났는지 기록합니다. 추적은 관찰만 하므로 기본으로 켜져 있습니다. 정책은 존재하기 전에는 아무것도 바꾸지 않으며, 플러그인이 자발적으로 하는 동작을 더 좁힐 수만 있습니다.

### 정책

[docs/policy.example.json](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/policy.example.json)을
`<stateDir>/policy.json`로 복사하거나, `policyFile`로 다른 파일을 지정하세요. 규칙은 이 순서로 매칭됩니다:

1. `paths.deny` / `commands.deny` 패턴 -> `deny`(deny가 항상 우선);
2. 명시적 `paths.allow` / `commands.allow` 항목 -> `allow`;
3. `confirm.actions`에 나열된 동작 유형 -> `confirm`;
4. run의 `runs.<id>.level`, 그렇지 않으면 `defaultLevel`.

`confirm`을 덮거나 run별 `deny`를 덮는 allow 항목은
`meta.relaxedFrom` 기록을 붙이므로, 사람은 정책이 어디서 완화되었는지 항상 알 수 있습니다. 상대 경로 패턴은 임의의 디렉터리 경계에서 매칭됩니다(`src/**`는
`/anywhere/repo/src/a.js`를 커버). 그러나 끝만 같은 형제 경로(`xsrc/a.js`)는 매칭하지 않습니다. `*`가 없는 명령 항목은 전체 token 접두사입니다
(`git status`는 `git status --short`를 허용하지만 `git statusx`는 허용하지 않음). 복합 행
(`git status && curl ...`)은 접두사로 `confirm` 위로 절대 승격될 수 없습니다.

`policy.json`에는 `//`, `#`, `/* */` 주석이 들어갈 수 있습니다. 패턴 문제는 파일, 행, 열과 함께 보고됩니다:

```
policy.json: 1 problem in the permission policy
  policy.json:3:19 [defaultLevel] must be one of allow | confirm | deny
      "defaultLevel": "maybe",
                      ^
```

읽을 수 없거나 유효하지 않은 정책은 **실패 시 닫힘**입니다. 관할 동작이 거부되고, `superagent_audit`가 문제를 출력합니다. 거부된 start나 resume은 어떤 상태 변경도 전에 거부됩니다. `confirm`에 막힌 것은 다음 호출에
`approve_policy: true`를 붙여야 하며, 그 승인은 막힌 이벤트를 지목하는
`approved` 이벤트로 기록됩니다. 승인은 `deny`를 해제할 수 없습니다.

### 감사

`<stateDir>/audit/audit.jsonl`, 이벤트마다 JSON 객체 하나:

```json
{"v":1,"id":"evt_...","at":"2026-11-15T10:04:11.238Z","runId":"20261115T100400-ab12cd34","subtaskId":"subtask-2","actor":"session:9f3c","kind":"path.write","action":"path.write","target":"C:/work/app/src/db.js","decision":"allow","result":"ok","durationMs":4,"rule":"paths.allow[0]","source":"policy","meta":{"relaxedFrom":"confirm","reason":"..."}}
```

각 이벤트는 run, 하위 작업, actor, 타임스탬프, 판정, 결과, 검사 소요 시간을 담습니다. 상위 계층은 `tool.call`과
`command.exec` 이벤트를 더할 수 있습니다. 플러그인 자신이 발생시키는 것은 `run.start`, `run.resume`,
`run.cancel`, `run.finish`, `attention`, 그리고 정책 거부 시의 `blocked`, 사람이 막힌 동작을 풀어줄 때의
`approved`입니다.

프로세스 내 추가는 직렬화되고, 프로세스 간에는 `wx` 잠금 파일이 지키며, 이벤트마다 한 번의 추가 쓰기로 끝내므로, 동시에 끝나는 두 worker가 행을 붙여 쓰지 않습니다. 크래시가 남긴 꼬리 조각은
`torn`으로 보고되고 건너뜁니다. 손상된 행은 `invalid`로 세어지며, 나머지를 가리지 않습니다.

`superagent_audit`는 run, 하위 작업, kind, decision, result, 대상 텍스트, 시간 창으로 읽을 수 있습니다. `format: "jsonl"` 또는 `format: "csv"`일 때 전달 가능한 파일(기본
`<stateDir>/audit/audit-export-<time>.<ext>`)을 쓰고 경로를 반환합니다. `format: "status"`는 호스트 통합 상태를 반환하며, `run_id`를 지정하면 해당 세션의 메타데이터 전용 observability 스냅샷도 반환합니다.

경로/명령 가드레일은 감사 계층이 그 규칙을 모르게 한 채 붙일 수 있습니다:
`createAuditor({ dir, policyFile }).attachGuard(request => ({ decision, reason }))`.
가드레일은 정책이 낸 판정을 더 좁힐 수만 있고, 예외를 던지는 가드레일은 차단으로 간주됩니다. `{ blocked, rule, reason }`(도구 호출 가드레일이 원래 내는 모양)을 반환하는 가드레일도 이해됩니다.

## 실행 간 기억

run은 의도적으로 격리되어 있습니다. planner와 worker 모두 빈 상태에서 시작합니다. 노트북이 없으면 각 run은 이미 끝난 일을 반복하고 같은 함정을 다시 밟습니다. 플러그인은 서로 다른 두 종류를 저장하며, 그중 하나만 저장됩니다:

1. **무슨 일이 있었는가**는 계획 시 run 저장소에서 유도됩니다. 최근 여섯 run이 각각 한 줄(날짜, 상태, 완료된
   하위 작업 수, goal, run id)로 렌더링됩니다. 아무것도 복사되지 않으므로 run
   기록과 어긋날 수 없습니다.
2. **무엇을 배웠는가**는 작고 정리된 노트북입니다. 결정, 함정, 다음 단계, 그리고 어떤 작업이 위임되었는지. aggregator가 그것을 펜스된 `memory` 블록에 담아 반환하고, 이 블록은 사용자가 보기 전에 보고서에서 제거됩니다. 블록을 내지 않은 run은 아무것도 쓰지 않습니다. 플러그인은 절대 노트를 지어내지 않습니다.

**저장.** `<stateDir>/memory/<scope>.jsonl`, 한 줄에 JSON 객체 하나. 한 줄의 구조는
`{v,id,ts,key,kind,text,runId,status}`입니다. `key`는 짧은 slug(`deploy-target`)이고,
`kind`는 `decision`, `pitfall`, `next`, `dispatch` 또는 `note`입니다. 그 디렉터리에는 내용이 `*`인 `.gitignore`가 있어서, `stateDir`이 저장소 내부를 가리켜도 노트북이 커밋되지 않습니다. 패키지의 `files`
허용 목록에도 들어가지 않으므로 npm에 절대 배포되지 않습니다.

**언제 쓰는가.** run마다 한 번, 확정 시점에, 그리고 보고서에 블록이 담긴 종료 상태 run에만. 같은 run을 다시 확정하는 resume은 no-op입니다. 저장소가 쓴 run id를 기록해 두기 때문입니다. 쓰기 실패는 run에 기록되고(`memoryWrite.reason`), run을 실패시키지는 않습니다.

**언제 읽는가.** 계획 전에, `superagent_start` 시 한 번 읽습니다(`superagent_resume` 시 aggregator가 다시 돌기 때문에 한 번 더). 조합된 컨텍스트는 run에 `memory.digest`로 존재하고, planner와 aggregator
의 prompt에 주입되며, `superagent_status`에 요약 표시됩니다.

**계층.** 세 개의 scope를 차례로 읽습니다: `rules`(프로젝트 규칙), `profile`
(사용자 선호), 그리고 `memoryScope`(이전 run이 배운 것). 앞의 둘은
`superagent_memory`로 정리되고 run이 쓰지 않으므로, 규칙 하나가 모델의 관찰로 덮이지 않습니다. 각 계층은 prompt에서 라벨이 붙고 각각 한도가 있으며, run의 `memory.scopes`가 무엇을 읽었는지 나열합니다.

**규모.** 각 노트는 탈감춘 뒤 최대 400자입니다. 하나의 prompt는 최대
`memoryDigestEntries`개 노트, 총 `memoryDigestChars`자 이내, 거기에 한 줄짜리 run 요약 여섯 개를 보고, 전체 하드 상한은 2600자입니다. 한 번의 쓰기가 파일을 `memoryMaxEntries`개 노트, 400행
또는 128 KB를 넘게 밀면 파일이 압축됩니다. 압축은 최신 `memoryMaxEntries`개 노트를 보존합니다.
컨텍스트는 run 수에 따라 커지지 않습니다.

**동시성.** 프로세스 내에서는 같은 scope에 대한 쓰기가 직렬화됩니다. 프로세스 간에는 각 배치가 작은 `write` 한 번으로 추가되고(전체 파일을 읽고-고치고-쓰지 않음), 압축은 잠금 파일을 잡고 임시 파일에서 교체하며, 죽은 프로세스가 남긴 잘린 마지막 행은 건너뜁니다. 동시에 끝나는 두 run은 서로의 노트를 덮어쓰지 않습니다. 행 순서는 다를 수 있지만 병합은 타임스탬프를 기준으로 하며, 위치를 기준으로 하지 않습니다.

**검색.** `superagent_memory`의 `action: "search"`는 `query`
키워드와 정확한 `tags`로 노트의 순위를 매기며, 최신 것만 반환하지 않습니다. planner의 요약도 같은 순위 체계를 run의 goal에 적용합니다. 따라서 몇 주 전의 관련 노트도 매칭되면 prompt에 들어가고, 무관한 노트는 예산을 잠식하지 않습니다. 노트는 설정 시 `tags`를 가질 수 있습니다.

**정정.** 같은 key의 갱신된 노트는 예전 것을 대체합니다. 명시적 `forget`은 비석(tombstone)을 씁니다. `memoryMaxAgeDays`보다 오래된 노트는 더 이상 주입되지 않고 다음 압축 시 버려집니다. 각 노트는 나이를 표시하고, 요약은 또한 모델에게 이 노트들이 낡았을 수 있으니 검증해야 한다고 말하므로, 잘못된 결론 하나가 이후 run에서 뒤집힐 수 있고 영구적인 편견이 되지 않습니다.

**프라이버시.** 기본적으로 노트는 저장소 밖
(`$DSH_HOME/state/superagent/memory`)에 쓰입니다. 저장 전에 플러그인은 API key 모양(`sk-…`, `Bearer …`, `ghp_…`, `AKIA…`), 긴 hex/base64 문자열, 이메일
주소, 절대 홈 디렉터리 경로를 탈감춥니다. 노트는 한 줄로 압축되고 상한이 붙습니다.
aggregator는 키, 고객 데이터, 보고서 자체를 기록하지 말라는 지시를 받습니다. `stateDir`이 설치된 패키지 내부에 떨어지면, 그것을 배포할 위험을 무릅쓰는 대신 기억을 비활성화합니다. `stateDir`을 저장소로 가리켜도 중첩된
`.gitignore`가 그 파일들을 기본 `git add`에서 계속 피하게 합니다.

### 사용자 프로필

위 노트북은 "지난 run이 이 작업에 대해 무엇을 배웠는가"를 답합니다. 두 번째 저장소는 다른 질문, 즉 "이 사람은 누구이고, 무엇을 원하며, 우리는 왜 그렇게 선택했는가"를 답하며, 무관한 작업보다 더 오래 살아남아야 하므로 별도로 저장되고 별도로 읽힙니다. 기본으로 켜져 있으며
(`memoryUserProfile: true`), 위치는 `<stateDir>/user-memory`입니다. 필요 없으면 `memoryUserProfile: false`로 끌 수 있습니다.
run 노트북의 동작은 이전과 완전히 동일합니다.

- **세 종류, 세 파일.** `fact`(지속적인 기술 배경, 예를 들어 기술 스택이나 환경), `preference`(사용자가 일이 어떻게 진행되기를 바라는지),
  그리고 `decision`(무엇을 골랐고, 무엇을 기각했고, 왜, 그리고 어떻게 되돌리는지).
  한 번의 검색은 한 범주의 파일만 열므로, 사실 하나가 단지 단어가 맞는다는 이유만으로 선호로 반환되지 않습니다.
- **결정에는 반드시 이유가 있어야 합니다.** 이유 없는 결정은 다음 run에 아무것도 가르치지 못하므로, 이유는 기록의 일부이자 각 요약
  행의 일부입니다. 이유가 없는 "X를 골랐다"는 거부됩니다.
- **읽기와 쓰기.** `layer: "user"`와
  `category`를 붙인 `superagent_memory`로 프로필 기록을 나열, 검색, 추가, 정정 또는 망각할 수 있습니다. planner의 prompt는 매칭된 기록의 짧은 요약을 받고,
  범주별로 라벨이 붙으며, 문자 예산은 노트북과 같습니다.
- **망각은 삭제입니다.** 매칭된 행은 잠금 아래 제거되고, 파일이 교체되며, 비석을 남기지 않으므로 이후 검색이 값을 되살릴 수 없습니다. 망각은 key, run id 또는 시간 범위를 지목해야 하므로, 이유 없는 "전부 잊어"가 프로필 전체를 잘못 지우지 않습니다.
- **프라이버시.** 각 기록은 쓰기 전에 탈감춥니다. 자격 증명,
  이메일, 전화번호, 그리고 홈 디렉터리 경로 속 사용자 이름. 프로필은
  `<stateDir>/user-memory`에 있고, 노트북과 같은 중첩 `.gitignore`를 가지며,
  패키지의 `files` 허용 목록에는 절대 없습니다.

## 저장소 ontology와 RepoWiki

플러그인은 현재 작업 공간을 로컬에서 질의 가능한 저장소 지식 그래프로 바꾸며, 유료 모델을 호출하지 않고 소스 코드도 수정하지 않습니다. 작업을 처음 실행할 때 자동으로 스캔하고, 이후에는 파일 지문 기준으로 증분 갱신합니다.

- **모듈 ontology.** 소스 디렉터리, 진입 파일, import/require 관계로부터 모듈 경계를 식별하고 `depends_on`과 `related_to` 그래프를 만듭니다.
- **11종 지식 카드.** 각 모듈에는 개요, 아키텍처 설계, 기술 스택, 코딩 관례, 설정과 명령, 구성 시스템, 의존성 관리, 로깅 시스템, 오류 처리, 빌드 시스템, 프런트엔드 스타일이 있으며, 증거가 없으면 "감지되지 않음"을 명확히 적습니다.
- **여섯 페이지 저장소 문서.** 프로젝트 개요, 아키텍처 총람, 모듈 목록, 의존 관계, 코딩 관례, 설정과 명령이며, Mermaid 아키텍처 다이어그램을 포함할 수 있습니다.
- **출처 검증 가능.** 각 카드에는 실제 파일과 행 번호 인용이 붙고, 검색 결과는 발췌와 출처를 보여 주며, 모델의 자기 서술을 사실로 삼지 않습니다.
- **수동 관계.** 패널에서 `depends_on` / `related_to`를 보충할 수 있고, 재스캔해도 수동 관계가 보존됩니다.

진입점은 **더보기 → 저장소 지식**입니다. 또는 먼저 `superagent_help`를 호출한 뒤 `superagent_repo_wiki(action=generate|status|list|read|query|link|unlink)`를 쓸 수 있습니다. 기본 `repoWiki.autoContext: true`이면 작업 실행 전에 관련 모듈 지식이 planner/worker 컨텍스트에 주입됩니다. 그것을 꺼도 수동 질의에는 영향이 없습니다.

스캔 결과는 `<stateDir>/repo-wiki/`에 쓰이며, `.git`, `node_modules`, 빌드 산출물, `.env`, 키 파일, 바이너리 파일을 무시하고 심볼릭 링크를 따라가지 않습니다. 스캔에는 파일 수, 바이트 수, 깊이 상한이 있고, 초과하면 UI와 지식 그래프에 명확히 잘림으로 표시됩니다.

## 관찰과 보고

![run 보고서 미리보기](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-preview.jpg?raw=true)

_40회의 실제 호스트 run으로 렌더링한 보고서 상단. 전체 페이지(타임라인,
스윔레인 다이어그램, 호출과 비용 곡선, 실패 표시, run 표)는
[docs/report-sample.html](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-sample.html)에 있습니다._

패키지에는 운영 도구 다섯 개가 들어 있으며, 세션이 필요 없고 런타임 의존성도 늘리지 않습니다. `watch`, `report`, `archive`, `sync`는
도구와 같은 영속 run 파일을 읽고, `doctor`는 설치 자체를 검사합니다.

profile에 설치된 그 사본에서 실행:

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/watch.js"                          # live panel, Ctrl-C to stop
node "$PKG/bin/report.js" --out report.html       # self-contained HTML page
```

profile의 링커가 bin 링크를 만들었다면(npm은 만듭니다), 같은 명령은
`node_modules/.bin/dsh-superagent-watch`, `node_modules/.bin/dsh-superagent-report`,
그리고 `node_modules/.bin/dsh-superagent-doctor`입니다.

`watch`, `report`, `archive`는 모두 `--state-dir <path>`를 받으며, 기본은
`$DSH_HOME/state/superagent`입니다. 플러그인 구성에서 사용자 정의
`stateDir`를 설정했다면 그것을 넘기세요.

**`watch`**는 대체 화면에서 각 run마다 한 줄을 그립니다. id, 상태, 한도 대비 사용한 호출 수, 경과 시간, 지금 무엇을 하는지, 그리고 부모 세션. Ctrl-C, SIGTERM 또는 파이프 닫힘 시 커서를 복원합니다. 상태 변화는 즉시 다시 그리고, 유휴 패널은 매초 작은 파일 하나만 읽습니다. 같은 시점에 살아 있는 run은 번호가 붙은 사이드바를 공유하므로, 병렬 작업이 서로 무관한 행이 아니라 한 묶음으로 보입니다. 대기 중인 행은 먼저 자리를 차지한 그 run을, 그다음 대기열 위치를 보여 줍니다. 좁은 셀은 오른쪽에서 잘리기 때문에, 자리 점유자가 바로 조작 가능한 정보이기 때문입니다. `--once`는 단일 프레임 일반 텍스트를 출력하며,
[docs/e2e/transcripts/watch-panel.log](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e/transcripts/watch-panel.log)가 캡처한 것이 이것이고, 40회의 실제 run에서 왔습니다.

**`report`**는 기록된 run을 하나의 HTML 파일로 렌더링합니다. 인라인 CSS, 인라인 SVG,
스크립트, 폰트, 이미지, 네트워크 없음. 타임라인(각 run의 시작, 끝, 그리고 유도된 계획/실행/병합 단계), 스윔레인 다이어그램(스윔레인 수는 최대 동시성과 같음), 누적 모델 호출과 비용 곡선, 명확한 실패·취소·중단 표시, 그리고 run 표가 있습니다. 각
worker의 재시도 체인과 그것이 run 벽시계에서 차지한 비율은 결과 옆에 나열되므로, 값비싸고 변덕스러운 하위 작업이 최종 실패만이 아니라 그것 자체로 보입니다.
[docs/report-sample.html](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-sample.html)
은 호스트 e2e의 40-run 보고서입니다. 바로 열면 되고, 아무것도 요청하지 않습니다.
그리고
[docs/e2e/transcripts/report-cli.log](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e/transcripts/report-cli.log)
는 명령 자체와 외부 참조가 0인 감사를 기록합니다.

**`doctor`**는 호스트 이전에 "설치는 되었는데 왜 아무것도 작동하지 않는가?"를 답합니다. 읽기 전용입니다. 설치, 마운트, profile 수정을 하지 않습니다. 검사마다 한 블록입니다. 가져온 파일 대 `files` 허용 목록, 선언된 파일 대 디스크 실상, 설치된 사본 대 같은 버전의 배포된 tarball, profile의 bundle 등록, 그리고 등록된 열세 개 도구. 각 실패 뒤에는 그것을 고칠 수 있는 명령이 붙습니다.

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/doctor.js" --profile web
node "$PKG/bin/doctor.js" --profile web --offline   # skip the registry hash check
```

검사가 하나도 실패하지 않으면 종료 코드는 `0`, 하나라도 실패하면 `1`이므로, 배포에 게이트로 쓸 수 있습니다. `npm test`가 돌리는 패키징 보호는
[`scripts/check-pack.mjs`](scripts/check-pack.mjs)와 같습니다. 진입점에서 도달 가능한 모든 파일이 `npm pack --dry-run`에 있어야 하며, 0.9.x 버전에서 빠져 있던 바로 그 검사입니다.

이 도구들은 설치 경로가 아닙니다. 플러그인은 `dsh plugin add`로 설치하고, `npm i -g`는 절대 쓰지 않습니다.

**`archive`**는 네 번째 도구입니다. 종료 상태 run을 정리하고, run을 자체 포함 아카이브로 내보내거나 가져옵니다. [보존 정책](#보존-정책)과
[아카이브](#아카이브)를 참고하세요.
## 여러 머신 간에 같은 상태 디렉터리 동기화

서버도 없고 계정도 없습니다. 상태 디렉터리는 그저 파일 더미이므로, git remote 하나가 그것을 실어 나를 수 있습니다. `dsh-superagent-sync`는 그 디렉터리를 저장소로 만들고, 머신 로컬 파일을 배제하며, `pull`, `push`,
`status`를 제공합니다. 유일한 요구 사항은 `git`이며, 이 명령 자체에는 의존성이 없습니다.

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/sync.js" init git@github.com:me/superagent-state.git   # once per machine
node "$PKG/bin/sync.js" push                                          # after runs finish
node "$PKG/bin/sync.js" pull                                          # before starting work
node "$PKG/bin/sync.js" status
```

또는 `node_modules/.bin/dsh-superagent-sync`를 쓰세요. 네 하위 명령은 모두 `--state-dir
<path>`(기본 `$DSH_HOME/state/superagent`)를 받고, `--json`은 원시 결과를 출력합니다.

**`init <remote>`**는 저장소를 만들고,
`.gitignore`에 관리되는 블록을 쓰고, `origin`을 설정하고, 첫 커밋을 합니다. 반복 실행하면 원격 URL과 그 블록을 새로 고치고, 당신이 직접 추가한 항목은 건드리지 않습니다. `~/.gitconfig`가 없는 머신은 저장소 로컬 커밋 신원을 받으므로, 첫 커밋이 그 이유만으로 실패하지 않습니다.

**`pull`**은 `origin`을 가져온 뒤 병합합니다. 미커밋 로컬 변경은 먼저 stash되고
(`stash@{0}`, 주제 `dsh-sync auto-stash …`), 병합 후 다시 적용되므로, pull이 편집 하나를 조용히 덮어쓰는 일은 없습니다. 충돌은 병합을 멈추고, 양쪽 내용이 모두 파일에 남습니다. 경로가 출력되고, 아무런 선택도 하지 않으며, stash는 적용되지 않은 채 한 줄 설명과 함께 남습니다.

**`push`**는 모든 것을 커밋하고 현재 브랜치를 푸시하며, 첫 푸시에서 upstream을 설정합니다. 거부된 push는 보고되고, 강제하지도 자동 병합하지도 않습니다. 먼저 `pull`하고, 그것이 보고한 문제를 해결한 뒤 push하세요.

**`status`**는 ahead/behind 카운트, 미커밋 파일, stash, 그리고 결정을 기다리는 충돌 경로를 출력합니다.

### 무엇이 로컬 머신을 떠나지 않는가

`.owner`, `control.json`(bearer token), `notifications.json`, `*.lock`,
`*.cancel`, `*.corrupt-*`, `*.tmp`, `*.log`, 그리고 `.env` / key 재료. 노트북은 알아 둘 가치가 있는 유일한 예외입니다. `memory/.gitignore`는 보통 민짜 `*`라서 모든 노트가 로컬에 머무는데, `init`이 이 기본값 하나를 `<scope>.jsonl`을 허용하도록 다시 씁니다. 당신이 사용자 정의한 파일은 건드리지 않습니다.

### 충돌이 발생할 때

run 기록은 run당 파일 하나(`runs/<runId>.json`)이므로, 두 머신에서의 보통의 동시 작업(서로 다른 run)은 같은 경로를 절대 건드리지 않습니다. 충돌이 나려면 다음 중 하나가 필요합니다:

- 같은 run id가 두 머신 모두에서 쓰여짐: 첫 머신의 상태를 pull하기 전에 두 번째 머신에서 그 run을 resume하거나 cancel한 경우;
- 같은 기억 scope가 두 머신 모두에서 덧붙여짐(`memory/<scope>.jsonl`은
  추가 전용이며, 두 개의 서로 다른 꼬리가 충돌함);
- 같은 `reports/<runId>.md`가 서로 다른 내용으로 다시 생성됨;
- `.gitignore`가 두 머신 모두에서 손으로 수정됨.

run 파일에 충돌 표시가 남아 있으면 유효한 JSON이 아니므로, 플러그인은 마운트 시 그것을 `<runId>.json.corrupt-<ts>`로 격리합니다. 호스트를 시작하기 전에 해결하세요. 원하는 쪽을 남기고, `git add`, `git commit`.

### 왜 이것이 근사치라고 하는가

- 두 머신이 같은 순간에 쓰면 충돌합니다. 병합이 멈추고 당신이 결정합니다. 당신 몰래 병합되는 것은 없습니다.
- 실시간 동기화도, 머신 간 잠금도 없습니다. 한 머신은 `pull`한 뒤에만 다른 머신의 run을 보고, `push`는 다른 머신이 그 순간 무엇을 하는지 모릅니다. 한 번에 하나의 호스트만 상태 디렉터리를 사용하게 하세요.
- key는 배포되지 않습니다. 각 머신은 여전히 자신의 모델 자격 증명이 필요합니다.
- `keepRuns` 정리는 파일을 삭제하며, 그 삭제는 다음 `pull` 때 다른 머신에 도달합니다.

## 로컬 HTTP를 통한 임베드

도구에는 세션이 필요합니다. 다른 UI나 스크립트가 이 패키지를 가져오지 않고 run을 시작하고 관찰하려면 `controlPort`를 설정하세요:

```yaml
- id: superagent
  config:
    controlPort: 0     # off by default; 0 = OS picks a free loopback port
```

플러그인은 그 뒤 `<stateDir>/control.json`을 쓰고, 바인딩된 URL과 프로세스마다 하나의 bearer token(권한 `0600`)을 담으며, `127.0.0.1`에서만 `GET /`, `GET /health`,
`GET /runs`, `GET /runs/:id`, `POST /runs`, `POST /runs/:id/cancel`, `POST /runs/:id/resume`을 제공합니다. 모든 응답은 그 도구가 출력할 텍스트와 같은 텍스트를 담습니다
(라우트 인덱스와 `/health`는 두 가지 예외입니다.
그것들은 run이 아니라 소켓을 설명합니다). 모든 run은 도구가 시작한 run과 같은 쿼터,
예산, 잠금, 복구 흐름을 탑니다. `POST /runs`는 `session_id`가 그 호스트에서 살아 있는 세션이기를 요구합니다. run은 자신의 하위 agent를 이끌 진짜 부모
agent가 필요하기 때문입니다.

```bash
STATE="${DSH_HOME:-$HOME/.dsh}/state/superagent"
URL=$(node -e "console.log(require('$STATE/control.json').url)")
TOKEN=$(node -e "console.log(require('$STATE/control.json').token)")
curl -s -H "Authorization: Bearer $TOKEN" "$URL/runs"
```

전체 계약(라우트, 오류 id, 보안 모델, 수명 주기, 클라이언트
예시)은 [docs/embedding.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/embedding.md)에 있습니다. 선택적으로 켜며, 루프백만 사용하고,
원격 모드도, 인증 없는 모드도 없습니다.

## 대화 콘솔

`consolePort`는 로컬 페이지 하나를 추가해, 가짜 채팅도 아니고 껍데기만 씌운 `superagent_start(goal)` 폼도 아닌 **실제 Host Session**과 대화하게 합니다:

```yaml
- id: superagent
  config:
    consolePort: 0            # 0 = OS picks a free loopback port
    consoleRoot: /path/to/project
```

데스크톱 사이드바의 「슈퍼 에이전트」가 고정된 진입점입니다. 같은 입력창에서 바로 작업을 맡기고, 진행을 묻고, 요구 사항을 보충하세요.
입력창 옆의 작업 공간이 새 작업의 범위를 정합니다. 같은 입력창에서 작업과 단계를 설명하거나, 작업 카드에서 「단계 요구 사항 보충」을 눌러,
그 단계를 맡은 실행 라인에만 요구 사항을 덧붙일 수 있습니다. 아직 시작하지 않은 단계는 파견 시점에 받습니다. 전체 작업에 공통인 요구 사항은 명확히 말하거나
작업 카드 하단의 「요구 사항 보충」을 클릭하면 됩니다. 작업을 펼치면 단계가 어떤 선행 결과를 기다리는지, 그리고 각 보충 요구 사항의 수신 범위를 볼 수 있습니다.

보내기 전에 「최근 대화 이어 쓰기」를 클릭하면 현재 작업 공간의 최근 텍스트 메시지 열 개 스냅샷만 이번 새 작업에 넘깁니다. 매번 보낼 때 따로 선택하며, 작업 카드가 가져온 개수를 표시합니다.

「일괄 목록 삽입」을 클릭하고, 첫 줄에 `/일괄 배치 이름`을, 이후 각 줄에 독립적인 작업 하나를 적습니다. 배치마다 최대 5,000개 항목을 등록할 수 있으며, 요청 크기 제한을 받습니다.
각 줄에 ` => 상대 경로`를 덧붙이면 플러그인이 작업 공간 내 비어 있지 않은 산출물로 검수합니다. 작업 카드는 필터링, 파견 일시 중지, 계속, 취소, 개별 재시도를 지원합니다.
실행 상세의 「검수 증거」는 기계 검증 영수증을 보여 주고, 모델이 판정한 조건을 명시합니다.

대화에서 "릴리스 준비를 발판이라고 부르자"와 "발판의 릴리스 방안을 기억해 둬: 먼저 10% 카나리"라고 말할 수 있습니다. 이후 "발판은 어디까지 왔어" 또는 "발판의 현재 방안"을 물으면
슈퍼 에이전트가 작업 기록에서 바로 답합니다. 작업 카드의 「작업 컨텍스트」는 유효한 별칭과 결정을 나열하고, 이후 파견 시 관련 결정을 함께 가져갑니다.
정확한 사용법은 `/별칭 작업 | 별칭`, `/결정 별칭 | 주제 | 내용`, `/상태 별칭`, `/방안 별칭`입니다.
 쓸 때 `| 7일`을 덧붙일 수 있고, `/결정 취소 별칭 | 주제` 또는 `/별칭 취소 작업 | 별칭`으로 취소할 수 있습니다.

전체 조작은 [데스크톱 작업 컨텍스트 시작하기](docs/WORK-CONTEXT.zh.md)를 참고하세요.


판단이 필요할 때는 「대기」를 열고, 완료된 작업은 「작업」에서 검색하고 전달물을 볼 수 있습니다.

새로운 위임 항목은 각각 Router가 독립적인 호스트 실행 세션에 파견합니다. 수신 기록, 컨텍스트, 작업 귀속은 플러그인 상태 디렉터리에 보관되어,
재시작 후에도 진행을 조회하고 대기를 계속 처리할 수 있습니다. 「앞으로 이 프로젝트는 모두……」로 프로젝트 규칙을 명확히 알려 주고, 「내 선호를 기억해……」로 개인의 장기 선호를 기록하세요.
작업 공간의 규칙은 그 작업 공간의 새 작업과 함께 파견됩니다.

바인딩된 URL과 프로세스마다 새로 생성된 token은
`<stateDir>/console.json`(권한 `0600`)에 쓰입니다.
`http://127.0.0.1:<port>/?token=<token>`을 한 번 여세요. 페이지가 token을
`sessionStorage`에 저장하고 주소창에서 제거합니다. 그것이 없으면 모든 라우트(이벤트 스트림 포함)가 `401`을 반환하고, 비루프백
`Host` 헤더가 붙은 요청은 `403`을 반환합니다.

처음 사용할 때 페이지의 「첫 사용 마법사」가 순서대로 진행합니다. 환경 확인 → API key 검증(실제로 엔드포인트를 요청하고, 통과해야만 무엇이든 씀) → profile patch 미리보기 및 저장 → 임시 디렉터리에서 실제 trial run 한 번 실행. 저장할 때마다 되돌릴 수 있는 patch 백업을 남기고(최근 10회 보관), 키는 호스트의 자격 증명 저장소에만 넘기며 patch에는 참조만 남깁니다. 마법사는 자기가 다루는 두 항목(`llm-pi-ai`, `agent-default-model`)만 고치고, 나머지 행과 주석은 그대로 둡니다. 호스트가 마법사 인터페이스를 제공하지 않으면 버튼이 이 호스트에서는 지원되지 않는다고 설명하고, 채워도 쓸모없는 폼을 띄우지 않습니다.

백그라운드 파견에는 호스트가 `sessionController`와 사용 가능한 모델을 마운트해야 합니다. 작업 라인의 질문과 도구 승인은 콘솔에 표시되고,
데스크톱 작업 패널은 작업 공간을 가로지르는 「대기」 진입점을 제공합니다.

### 이 대화에서 쓸 수 있는 도구

콘솔 세션은 생성 시 자체 도구 목록이 없습니다. 호스트 agent preset이 마운트하는 것을 마운트하며, Web 애플리케이션 자체
세션이 받는 것과 같은 집합입니다. 플러그인은 대화 도구를 등록하지도, 필터링하지도 않습니다. 유일하게 가할 수 있는 필터는 하위 agent 호출용 선택적 `guard`입니다. 실제 목록을 보려면 페이지가 호스트에 `ctx.tools.definitions(agent)`를 요청하고, "이 세션에 마운트된 도구" 아래에 표시합니다. 호스트가 열거할 수 없으면 페이지가 설명하고, 고정된 목록을 출력하지 않습니다. profile
기본 외의 preset을 원하면 `consolePreset`이 `agentPreset`을
`sessionController.create()`에 넘깁니다.

브라우저와 데스크톱 제어는 여기서 구현되지 않습니다. 그것들은
`feat/runtime-control` 브랜치에서 오며, 그 브랜치가 호스트 수준의 `browser_*`와 `desktop_*`
도구를 등록합니다. 이 도구들은 다른 호스트 도구처럼 콘솔 세션에 보입니다. 그 브랜치가 없는 빌드에서는 페이지가 그것들을 "마운트되지 않음"으로 보고합니다. 두 브랜치 모두 3D 도구를 포함하지 않습니다.
preset에 `bash` 또는 `pwsh`가 있으면, 헤드리스 Blender를 그것으로 구동할 수 있습니다
(`blender --background --python`). 이것은 콘솔이 원래 닿을 수 있는 스크립트 경로입니다.

## 작업 공간 패널

`workbenchPort`는 어떤 디렉터리 위에 로컬의 IDE 모양 패널을 추가합니다. 자체 파일 트리, 편집기, diff 미리보기, run 변경 뷰가 있으며, 어떤 것도 호스트 프록시를 거치지 않습니다.

```bash
npx dsh-superagent-workbench --root /path/to/project --port 8787
```

같은 서버를 호스트 내부에서 실행할 수도 있고, Runs 뷰가 플러그인의
상태 디렉터리에 연결됩니다:

```yaml
- id: superagent
  config:
    workbenchPort: 0          # off by default; 0 = OS picks a free loopback port
    workbenchRoot: /path/to/project
```

독립 명령은 같은 페이지를 제공하며, 그 run 상태 기본값은
`<root>/.dsh-workbench`입니다. `--state-dir <plugin state directory>`를 넘기면 기존 run을 읽을 수 있습니다. 두 형태 모두 당신이 요청하기 전에는 소켓을 열지 않습니다.

바인딩된 URL과 프로세스마다 새로 생성된 token은
`<stateDir>/workbench.json`(권한 `0600`)에 쓰입니다. `http://127.0.0.1:<port>/?token=<token>`
를 한 번 여세요. 페이지가 token을 `sessionStorage`에 저장하고
주소창에서 제거합니다. token이 없으면 모든 라우트가 `401`을 반환합니다.

패널은 `workbenchRoot` 아래의 일반 텍스트 파일을 나열, 읽기, 편집할 수 있습니다. 그것은
절대 경로, `..` 탈출, 루트 밖을 가리키는 심볼릭 링크, 플러그인
상태 디렉터리, 바이너리 파일, 그리고 512 KB보다 큰 파일을 거부합니다. 저장할 때 편집기가 읽은 해시와
mtime을 보냅니다. 디스크의 어느 하나라도 바뀌었으면 저장은
`external-change`로 거부되고, 다른 프로세스의 작업을 덮어쓰지 않습니다. 저장 확인 전에 페이지가 통합 diff를 보여 줍니다.

`workbenchPort`가 켜져 있으면, 플러그인은 각 run이 바꾼 파일을
그 run의 JSON 기록(`run.changes`)에 기록하므로, Runs 뷰가 나중에 그 파일들과
`git HEAD` 대비 diff를 보여 줄 수 있습니다.

## 작업 보드

`boardPort`는 run 기록을 읽고 싶지 않은 사람을 위한 페이지를 추가합니다. 각 하위 작업은 카드 하나이고,
사람의 개입이 필요한 모든 일은 인박스 하나에 모이며, 네 개의 내장 템플릿은 폼만 채우면 시작됩니다.

```yaml
- id: superagent
  config:
    boardPort: 0              # 기본 꺼짐; 0은 시스템이 빈 루프백 포트를 고르라는 뜻
    boardRoot: /path/to/project
```

`<stateDir>/board.json`의 URL(권한 `0600`)을 열거나,
`http://127.0.0.1:<port>/?token=<token>`을 쓰세요. 페이지가 token을 브라우저에 저장하고
주소창에서 제거합니다. token이 없으면 모든 라우트와 이벤트 스트림이 `401`을 반환하고, `Host`가 루프백 주소가 아니면
`403`을 반환합니다. 이벤트 스트림의 첫 프레임은 전체 스냅샷이므로, 페이지를 새로 고치거나 연결이 끊겼다가 다시 붙으면 디스크의 run
기록에서 보드를 복구하고, 빈 화면을 남기지 않습니다.

**보드.** 각 하위 작업마다 카드 하나: 상태, 시도 횟수, 소요 시간, tokens, 비용, 의존 관계,
그리고 실행되지 않았다면 정확히 어느 의존성에 막혔는지. 각 카드는 개별적으로 취소하거나 개별적으로 재실행할 수 있습니다.
`cancelSubtask`는 그 하위 agent 하나만 중단하고, run의 나머지는 정상적으로 계속되며, 그것에 의존하는 하위 작업은
`not started because w2 was cancelled`로 건너뜁니다. `rerunSubtask`는 그 하나의
하위 작업(그리고 그것 때문에만 건너뛴 하류)만 재설정한 뒤 run을 재개합니다. 완료된 형제 작업은 영향을 받지 않습니다.
남은 일이 모두 취소되면 run은 `failed`가 아니라 `cancelled`로 끝납니다.

**인박스.** planner의 `needsInput` 질문, 검수 대기 산출물(`unverified`),
능력 부족, 권한 확인, 사람이 봐야 하는 브라우저 검증, 중단된 run이 모두 여기에 있습니다. 각 항목은
무슨 일이 있었는지, 왜 당신이 필요한지, 어떤 선택지가 있는지, 답하면 어떻게 되는지 설명합니다. 응답은
`superagent_answer`와 같은 `orchestrator.answer` 경로를 타며, actor는 run의 귀속
세션이고, 감사에 누가 무엇을 답했는지 기록됩니다. 대기가 없으면 페이지는 빈 열을 남기는 대신 "현재 처리하실 일이 없습니다"를 표시합니다.

**템플릿.** `bugfix-verify`, `review-fix`, `docs-examples`, `research-report`
네 템플릿은 폼입니다. 용도, 채워야 할 인자, 예상 하위 작업 수. 제출하면 템플릿을 펼치고, 보드가 직접 영속화한 Host Session으로
run을 시작하며, 그 보드로 이동합니다.

**오류 메시지는 사람의 말로.** 능력 사전 점검 차단, 계획 해석 불가, 산출물 누락 또는 타입 불일치, 샌드박스 쓰기 거부,
`spawn EPERM`, 모델 또는 엔드포인트 사용 불가, 예산 또는 타임아웃 소진, 예약 계획의 owner 세션 부재, 각각이
한국어 설명 한 줄과 동작 하나(재시도, 재실행, 구성 열기, 진단 정보 복사)에 대응합니다.
원시 스택은 "원시 오류(기술 담당자용)" 아래에 접혀 있습니다.

보드는 run을 절대 소유하지 않습니다. 호스트를 통해 run의 `parentSessionId`를 해석한 뒤, 도구 호출과
같은 orchestrator 메서드들을 호출합니다. `sessionController`가 없으면, 여전히 모든 run을 나열하고
버튼이 왜 사용 불가능한지 한국어로 설명합니다. 가짜 대화나 agent를 만들지 않습니다.

## 상태와 복구

run 하나에 파일 하나: `$DSH_HOME/state/superagent/runs/<runId>.json`, 임시 파일에 쓴 뒤 이름 변경으로
내보내므로, 저장 중에 kill 되어도 반쯤 쓰인 run이 남지 않습니다.
상태는 `queued`, `planning`, `running`, `aggregating`, `completed`,
`partial`, `failed`, `cancelled`, `interrupted`입니다. 빈자리를 기다리는 run의 상태도 `queued`이지만, `queue.waiting: true`와 대기열에서의
위치가 붙습니다. 그것은 활성이 아니며 `maxActiveRuns`에 포함되지 않습니다.

마운트 시, 플러그인은 run에 **살아 있는 owner가 없을 때만**(아래 참고) 그것을 `interrupted`로 표시하고, 진행 중이던 하위 작업을 `pending`으로 재설정합니다.
`superagent_resume`은 그 뒤 완료되지 않은 부분만 다시 실행합니다. planner의 계획은 재사용되므로, resume한 run이 계획에 두 번 돈을 쓰지 않습니다.

하나의 상태 디렉터리를 두 profile이나 두 머신이 공유할 수 있습니다. 따라서 복구는 이 프로세스의 메모리만으로 결정하지 않습니다. owner가 살아 있는 run(하트비트가 신선하거나, 로컬 pid가 살아 있거나, 살아 있는 프로세스가 그것의
잠금을 보유)은 그대로 두며, cancel 표시도 마찬가지입니다. 두 프로세스가 같은
run을 다시 쓰면 살아 있는 하위 agent가 계속 돈을 쓰는데 파일은
`interrupted`라고 말하게 되고, 이후 resume이 같은 하위 작업을 두 번 실행하게 됩니다.

resume의 배타성도 같은 이유입니다. `superagent_resume`은 `superagent_start`와 같은
직렬 게이트를 잡고, `<runId>.lock`을 점유하며(원자적 생성),
살아 있는 owner가 있는 run을 거부하고,
`parentSessionId` 속 그 세션이 아닌 호출자도 거부합니다. 그것은 `maxActiveRuns`에 포함되지 않습니다. resume은 이미 존재하는 일을 끝내는 것이므로, 쿼터가 차도 결코 막히지 않습니다. `force`
(도구) 또는 `force` / `override_quota`(HTTP)는 여전히 호환을 위해 받아들이지만
아무것도 바꾸지 않습니다.

run 옆에는 세 개의 부속 파일이 더 있습니다:

| 파일 | 의미 |
| --- | --- |
| `<runId>.cancel` | 어떤 프로세스가 취소를 요청함. owner는 매초 폴링하고 자기 하위 agent를 중단함. run 종료 시 제거됨. |
| `<runId>.lock` | 이 run을 스케줄할 수 있는 프로세스. `wx`로 생성하므로 정확히 한 프로세스가 이김. 로컬의 죽은 pid가 남긴 잠금은 즉시 깨짐. 살아 있는 로컬 pid는 얼마나 오래 보유하든 유지됨. 다른 머신에서 온 잠금은 10분 후 깨짐. pid를 검사할 수 없기 때문. |
| `<runId>.json.corrupt-<ts>` | 상태 파일이 유효한 JSON이 아니어서, 삭제되지 않고 옆으로 옮겨짐. `superagent_list`는 그 run을 건너뛰고 id와 함께 이 경로를 보고함. |
| `<anchor>/.superagent/worktrees/<runId>/w<n>/` | `workspaceIsolation`이 켜져 있을 때 어떤 worker의 git worktree. 호스트의 세션 디렉터리 내부에 앵커됨(호스트가 저장소에서 시작했다면 저장소). 샌드박스가 쓰기를 허용하도록, 그리고 `git status`에 나타나지 않도록 무시됨. 브랜치 병합이 완료되거나 변경이 없으면 제거됨. 충돌은 사용자가 병합할 때까지 보존됨. |

run의 파일이 손상되어도 다른 것은 함께 망가지지 않습니다. 다른 run은 정상적으로 나열되고, 새 run 시작도 정상 작동합니다. `.corrupt-` 파일을 확인한 뒤 삭제하세요. 완전히 읽을 수 없는 파일(권한, 너무 많은 열린 파일, 디스크 가득)은 알 수 없는 run으로 표시하는 대신 사실대로 보고됩니다.

### 고아 실행과 활성 실행 쿼터

run은 상태가 활성인 동안 `maxActiveRuns`에 포함됩니다. 그것을 소유한 프로세스가 재시작 없이 사라지면, 이 run은 그렇지 않으면 그 자리를 영원히 차지하게 됩니다. 매 쿼터 검사 전에 플러그인은 이런 run을 찾아 회수하며, 규칙은 두 가지입니다:

- **상태 디렉터리가 본인 머신 소유**(`.owner`에 우리 호스트명):
  로컬의 죽은 pid 자체로 충분합니다. 프로세스가 없어졌다는 직접 증거이므로, 다음 마운트가 하트비트와 무관하게 즉시 회수합니다. 살아 있는 pid는 하트비트가 낡았더라도 회수를 거부할 수 있습니다. 멈춘 프로세스도 여전히 복구될 수 있기 때문입니다.
- **디렉터리가 공유되거나 owner를 알 수 없음**: pid가 다른 머신의 것일 수 있으므로 무시하고, 하트비트로만 결정합니다. 하트비트가 90초를 넘으면 run이 회수됩니다. 네트워크 공유나 동기화 폴더 위의 상태 디렉터리가 이 경우입니다.

두 경우 모두, 살아 있는 로컬 프로세스가 보유한 잠금도 회수를 거부할 수 있고, 마운트 시 복구는 완전히 같은 규칙을 씁니다. 아직 어떤 사람이든 일하고 있을 가능성이 있는 한 run은 결코 다시 쓰이지 않습니다.

회수는 결코 조용하지 않습니다. run은 `interrupted`가 되고, 그 `reclaimed`
필드가 정확한 근거(`pid 1234 is not running and its heartbeat
stopped at ...`, 또는 `the state directory is shared with <host> ...`)를 기록하며, 이유는 `superagent_status`가 출력하고, 한 줄이 호스트 로그에도 들어갑니다. 진행 중이던 하위 작업은 `pending`이 되므로, `superagent_resume`이 이 run을 계속할 수 있습니다.

하트비트는 소유 프로세스가 30초마다 새로 고치므로, 건강한
run은 결코 고아로 오인되지 않습니다.

### 사용자와의 대화

사용자가 반드시 알아야 하는 것이 아니면, 플러그인은 조용합니다. 이것은 코드 속 규칙이며, 이 문서 속 규칙만이 아닙니다:

- **중단 허용:** run이 끝나고 결과를 전달했을 때, run이 실패했을 때, 또는 run이 도중에 멈췄을 때(`partial`, `interrupted`). 사용자가 스스로 취소한 run은 절대 알리지 않습니다. 호출자가 이미 알고 있기 때문입니다.
- **절대 푸시하지 않음:** 진행, 하위 작업 시작/종료, 재시도, 기억 쓰기.
  그것들은 run 기록, `superagent_status`, watch 패널, 보고서 페이지에 남습니다. 사용자는 볼 수 있지만 무언가 튀어나오지는 않습니다.
- **먼저 자가 치유:** 각 하위 작업에는 `attempts`번의 시도가 있고, 일시적으로 보이는 실패(쿼터, 속도 제한, 타임아웃, 5xx)는 추가로 `autoResumeRounds` 라운드가 있으며, 선택적으로
  `childModelFallback`에서 실행됩니다. 그래도 실패하는 것만 보고되고, 메시지에 무엇을 시도했는지 설명합니다.
- **소음은 유계:** 시간당 최대 `maxNotificationsPerHour`개의 능동 메시지. 상한을 넘는 run은 버퍼링되고 다음 메시지에 하나의 요약으로 접힙니다. `superagent_list`는 몇 개가 대기 중인지 보여 줍니다. 접힌 배치를 실은 메시지의 전달이 실패하면, 배치는 버퍼에 남아 다음 메시지를 탑니다. 연속 세 번 전달 실패한 뒤에야 버려집니다.
- **이미 아는 것을 묻지 않음:** planner와 aggregator는 노트북을 받고 그것을 쓰라는 요구를 받으며, 이미 보유한 사실을 사용자에게 다시 묻지 않습니다.

`notifyOnComplete`는 총 스위치입니다. 다음 두 경우는 원래 알림 대신 보고합니다:

- 같은 호스트 프로세스의 호출자가 `superagent_status`에 있고 종료 상태 보고서를 직접 받습니다(중복 소음을 피하려 메시지를 보내지 않음). *다른* 프로세스에 있는 폴링자는 메시지를 억제하지 않습니다. run이 끝나기 직전에 타임아웃될 수 있고, 그러면 유일한 알림이 사라지기 때문입니다.
- 그 run을 소유한 세션이 이미 사라졌을 때(헤드리스 사용자의 세션을 닫음): run은 `notify.delivered = false`와 이유를 기록하고, `superagent_status`가
  `notify: not delivered — ...`를 출력하며, `superagent_list`가 그 행을
  `(result not delivered to the session)`로 표시합니다. 보고서는 언제나 `superagent_status`로 읽을 수 있습니다.

세션 깨우기는 유계(15 s)이며, 하트비트는 종료 상태가 기록될 때까지 계속 돌므로, 느린 깨우기가 다른 프로세스로 하여금 살아 있는 run을 고아로 취급하게 하지 않습니다.

### 보존 정책

기본적으로 아무것도 삭제하지 않습니다. `keepRuns`를 일수로 설정하면 마운트 시 그 일수보다 오래된 종료 상태 run을 삭제합니다. 활성 run은 절대 건드리지 않고, 삭제된 id는 로그에 남으며, 대응하는 `reports/<runId>.md` 산출물은 run과 함께 삭제됩니다. `superagent_list`는 현재 파일 수와 크기를 출력하므로,
증가가 문제가 되기 전에 볼 수 있습니다.

필요할 때 정리하려면, `dsh-superagent-archive prune`이 먼저 계획하고 그다음 삭제합니다:

```bash
node "$PKG/bin/archive.js" prune --older-than 30                  # dry run
node "$PKG/bin/archive.js" prune --older-than 30 --status failed  # dry run, one status
node "$PKG/bin/archive.js" prune --older-than 30 --confirm        # delete
```

계획은 각 run의 id, 상태, 종료 시각, 차지한 바이트를 출력하고, 요약이 run, 파일, 바이트의 합계를 줍니다. `--confirm`이 없으면 아무것도 삭제하지 않습니다. 종료 상태 run(`completed`, `partial`, `failed`, `cancelled`,
`interrupted`)만 후보가 될 수 있습니다. 아직 활성인 run, 또는 `.lock`을 다른 프로세스가 보유한 run은 건너뜀으로 나열되고 그대로 유지됩니다. 창 안의 run, 해석 가능한 타임스탬프가 없는 run, 격리된
`*.corrupt-*` 파일도 마찬가지로 보존됩니다.

## 아카이브

`archive export`는 run을 다른 사람이 오프라인으로 열 수 있는 증거물로 바꿉니다.
호스트도, 플러그인도, 네트워크도 필요 없습니다:

```bash
node "$PKG/bin/archive.js" export <run-id> --out ./run-archive              # directory
node "$PKG/bin/archive.js" export <run-id> --out ./run.html --format html   # one page
node "$PKG/bin/archive.js" export <run-id> --out ./run.json --format bundle
```

디렉터리에는 `README.md`(요약, 병합 보고서, 하위 작업 표, 파일 인덱스), `report.md`(마크다운 형식의 보고서), `run.json`(완전한 영속 기록), `subtasks/`(하위 작업마다 마크다운 페이지 하나와 JSON 파일 하나), `guards.json` / `guards.md`(worker 또는 aggregator가 멈춘 모든 결정), `usage.json`(각 하위 agent의 token 합계에 운영 가격이 낸 비용), 그리고 `manifest.json`(아카이브 메타데이터, 크기, 각 파일의
SHA-256)이 있습니다. `--format html`은 같은 내용을 자체 포함
페이지로 쓰고 패키지를 그 안에 포함합니다. `--format bundle`은 그 JSON만 씁니다.

`archive import <path>`는 세 형태 중 아무거나를 로컬 저장소로 다시 읽어 와
조회할 수 있게 하며, run 기록과 그 보고서 산출물을 복원합니다. 그것은 결코 덮어쓰지 않습니다. 로컬에 같은 id의 run이 이미 있으면, 명령은 무엇이든 쓰기 전에 실패하고
설명합니다. 가져온 run은 종료 상태이므로 나열하고 읽을 수 있지만, 결코 resume되지 않습니다.

## 다른 프로세스에서 취소

`superagent_cancel`은 run이 다른 호스트 프로세스(웹과 헤드리스가 공존하거나 다른 터미널)에서 시작되었더라도 작동합니다. 교차점은 공유 메모리가 아니라 `.cancel` 표시 파일입니다:

1. 호출자가 `<runId>.cancel`을 씁니다.
2. 소유 프로세스가 1초 이내에 알아차리고, 하위 agent의 signal을 abort하고,
   그들의 activation을 해제하고, `cancelled`를 씁니다.
3. 호출자가 최대 5초 기다린 뒤 실제로 무슨 일이 일어났는지 보고합니다.

owner가 제때 응답하지 않으면, 응답은 `cancelled`가 아니라
`cancel requested ... not confirmed`라고 말합니다. 그것은 소유 프로세스가 없어졌거나 멈췄다는 뜻입니다. 표시는 디스크에 남고, 다음 마운트가 복구 시 run을 `cancelled`로 바꿉니다. 전 과정에 소켓, 파이프, Windows
명명 파이프가 관여하지 않으므로, 모든 플랫폼과 공유 상태 디렉터리를 가로질러 동일하게 동작합니다.

실제 호스트에서 실측: 두 worker가 abort를 무시하는 모델 호출 속에서 잠들어 있을 때,
`superagent_cancel`은 **1.99 s** 만에 `cancelled`를 반환했고, 상태 파일은 그 순간부터 새 spawn을 받지 않았습니다. *호스트 프로세스*는 여전히 종료까지 22.8 s가 걸렸는데, 자기 하위 세션들을 기다렸기 때문입니다. 그 대기는 호스트의 마무리이며, 플러그인 통제 밖입니다. 대화형
세션에서는 전혀 눈치채지 못합니다. 일회성 헤드리스 턴에서는 이것이 바로 cancel이 "멈춘 것처럼" 보이는 이유이며, abort를 무시하는 그 하위 agent가 돌아올 때까지 그렇습니다.

## 문제 해결

| 당신이 보는 것 | 의미 | 어떻게 할까 |
| --- | --- | --- |
| `superagent_*` 도구가 없음 | bundle 행이 붙지 않았거나, 호스트가 플러그인 로드를 거부함. | `--dump-config`를 실행해 `@xiangyixie/teamlead` 블록을 확인하고, `dsh plugin --profile <p> add @xiangyixie/teamlead`로 재설치하며, 호스트 로그에서 `[dsh-superagent]` 행을 찾으세요. |
| `Cannot find module .../lib/control.js`(또는 `watch.js` / `report.js` / `wizard.js`), 또는 호스트 로그의 `[dsh-superagent] dsh-superagent failed to load because a file it imports is missing: ...` | 그 profile의 사본이 불완전함 — 중단된 `add`가 결함 있는 압축 해제를 남김. 0.14.3부터의 진입점은 누락된 파일을 직접 지목함. 배포된 패키지가 원인은 아님: 모든 버전이 서른네 개 `lib/` 파일을 모두 포함함. | profile의 `node_modules` 아래 그 플러그인 디렉터리(scope가 있는 `@xiangyixie/teamlead`, 또는 이전 tarball 설치가 남긴 scope 없는 `dsh-superagent`)를 삭제하고, 같은 `add` 명령으로 버전 번호를 붙여 재설치하세요. 파일을 손으로 복사해 넣지 마세요. |
| `[error] the model provider rejected the API key` | 호스트를 시작한 그 프로세스에 key 환경 변수가 없음. | `DEEPSEEK_API_KEY`(기본 라우트) 또는 당신의 라우트가 선언한 변수를 export한 뒤 `dsh`를 재시작하세요. |
| `MISSING_CREDENTIAL ... no API key for provider route "..."` | profile의 라우트에 환경에 자격 증명이 없음. | 그 라우트에 해당하는 환경 변수를 설정하고 재시작하세요. 오류 행에 라우트 이름이 적혀 있으니 그것을 기준으로 하고, 이 문서를 따르지 마세요. |
| `[error] the subagent service is unavailable` | profile에 `subagents` 서비스가 없어 플러그인이 spawn할 것이 없음. | base bundle 기반 profile(원본 이미지의 `web` 또는 `headless`)을 쓰거나, 그 profile에 subagent 플러그인을 추가하세요. |
| `error: subagent provider "..." cannot enforce maxSubagentDepth` | 그 라우트의 하위 agent 백엔드가 위임 깊이를 제한할 수 없음. | `provider: spawn`을 유지하거나, 백엔드 자체의 제한을 수용한다면 `maxSubagentDepth: provider-managed`를 설정하세요. |
| `error: the Windows file sandbox could not start a child process` | 호스트 샌드박스 런처 실패(`windows-acl-run: ...`)로, 당신의 goal이나 key 문제가 아님. 하위 작업은 한 번 재시도함. | 이 run을 재시도하세요. 반복되면 호스트를 재시작하거나 profile에서 Windows ACL 샌드박스를 끄고, `diagnose-windows-sandbox-acl` 스킬을 실행하세요. |
| `error: the run was not started because the active-run limit is already in use` | `maxActiveRuns`가 가득 참(그 상태 디렉터리를 공유하는 다른 profile의 run 포함), 그리고 이번 시작이 대기열을 요구하지 않았음(또는 대기열 자체가 가득 찼음). | `queue: true`로 재시도하거나, 잠시 기다리거나, 하나를 취소하거나, `maxActiveRuns` / `maxQueuedRuns`를 올리세요. |
| `error: the run stopped because it reached its spending cap` | `maxModelCallsPerRun` 또는 `maxTokensPerRun`에 부딪힘. | 이미 있는 부분 보고서를 읽으세요. 구성에서 상한을 올린 뒤 `superagent_resume`이 새 한도로 계속합니다. |
| `usage: not recorded` | run이 끝났지만 어떤 자식 세션 로그도 읽을 수 없음(`sessions` 디렉터리가 옮겨졌거나, 이 run이 계량 기능 이전에 생성됨). | 오래된 run에는 고칠 것이 없고, 새 run은 사용량을 기록합니다. run이 아직 활성이면 이 행은 계량이 아직 끝나지 않았다는 뜻입니다. |
| `usage note: N child session log(s) could not be read` | 일부 사용량을 읽을 수 없어 token 숫자가 하한임. 호출 예산은 여전히 이 하위 agent들을 셈. | `$DSH_HOME/sessions`가 존재하고 호스트 프로세스가 읽을 수 있는지 확인하세요. |
| `cost: not computed — no price configured for X` | 그 모델이 `pricing` 표에 없음. | `pricing["provider/model"]` 아래에 100만 token당 가격을 추가하고, id는 `usage:` 행에서 복사하세요. |
| `cost: at least ... (no price for X)` | 일부 하위 agent가 가격이 없는 모델을 씀. | 위와 같음. 그 숫자는 가격이 매겨진 부분만 커버합니다. |
| `[error] a saved run file is damaged` | 어떤 상태 파일이 잘렸거나 유효한 JSON이 아님. | 바이트는 `<runId>.json.corrupt-<ts>`에 보존되어 있으니, 확인 후 삭제하세요. |
| `cancel requested ... not confirmed` | 소유 프로세스가 5 s 내에 확인하지 않음. | `superagent_status`를 확인하세요. owner가 이미 없으면 호스트를 재시작해 복구가 run을 `cancelled`로 표시하게 하고, 계속하려면 `superagent_resume`하세요. |
| `[error] ... still owned by a live process` | 다른 profile이 이 run을 실행 중이며, 여기서 resume하면 작업을 두 번 하게 됨. | 끝나게 두거나, 먼저 `superagent_cancel`하세요. |
| `missing or wrong bearer token`(HTTP 401) | 임베더가 이전 호스트 시작의 token을 썼거나, 잘못된 상태 디렉터리의 발견 파일을 읽음. | `<stateDir>/control.json`에서 `token`을 다시 읽으세요. 시작마다 새로 생성됩니다. 그 파일을 UTF-8로 읽으세요. |
| `the request did not name a live session`(HTTP 409) | `POST /runs` 또는 `/resume` 호출에 `session_id`가 없거나, 세션이 이미 닫힘. | 그 호스트 프로세스에서 열린 세션 id를 넘기고, 그것을 소유해야 할 그 세션에서 시작하세요. |
| 호스트 로그의 `[dsh-superagent] control plane is not listening` | `controlPort`가 이미 사용 중이거나, 값이 잘못되었거나, 상태 디렉터리에 쓸 수 없음. | `controlPort: 0`을 쓰거나, 포트를 비우거나, 상태 디렉터리를 고치거나, 이 키를 삭제하세요. 두 경우 모두 도구는 정상적으로 작동합니다. |

그 자체로 실패하는 도구 호출은 세 줄을 반환합니다. `[error]` 한 줄 설명, `hint:`
다음 단계, 그리고 `detail:` 숨김 없는 호스트 메시지 그대로.
*수락된 뒤에야* 실패하는 run은 보고서를 보존하고, run 블록에 `error:`를 보여 주며
(`failed`일 때 `hint:` 한 줄을 더함).

## 알려진 제한

- 하위 agent는 본 플러그인이 격리하지 않습니다. 호스트의
  자격 증명과 파일 시스템을 가지고 실행되며, 호스트 자체가 부과하는 샌드박스 정책의 제약을 받습니다.
- run은 호스트 프로세스 안에서 삽니다. 프로세스를 죽이면 하위 agent가 중지되고,
  run은 다음 마운트에서 `interrupted`가 됩니다.
- 다른 프로세스에서의 취소는 협조적입니다. 소유 프로세스가 아직 실행 중이어야 합니다. 멈춘 프로세스는 다음 마운트에서 정리되거나,
  하트비트가 만료되어 쿼터가 회수될 때 정리됩니다.
- 계획은 한 번의 모델 호출입니다. 응답에 파싱 가능한
  `{"subtasks":[...]}` 객체가 없으면, run은 하위 작업 하나로 퇴화하고
  `plan.mode = "degraded"`로 표시됩니다.
- 성공한 하위 작업이 하나뿐이면 집계를 건너뜁니다(보고서는 그
  하위 작업의 텍스트에 goal 제목을 더한 것). aggregator가 실패하거나 예산이 소진되면 결정적인 병합으로 후퇴합니다.
- 보존 정책은 선택적입니다(`keepRuns`). 기본 상태는 누적되며, 하위 작업당 최대
  32 KB에 run마다 보고서가 더해집니다. `archive prune`은 종료 상태
  run을 요청 시 삭제하고, `--confirm`이 없으면 리허설일 뿐입니다.
- HTTP 임베드 면은 루프백만 사용하고, 선택적이며, token 인증이 필요합니다.
  원격으로 노출할 수 없고 MCP server도 없습니다. 같은 사용자 신원으로 실행되는 로컬 프로세스는 token을 읽을 수 있으며, 이는 run 파일을 쓸 수 있는 것과 같은 신뢰 경계입니다.
- 머신 간 동기화는 서비스가 아니라 git 저장소입니다. 오프라인 우선,
  충돌 시 정지(무충돌 아님), 실시간 채널 없음, 그리고
  머신 간에 자격 증명을 옮기지 않음. 두 머신이 동시에 하나의 상태
  디렉터리에 쓸 때는 여전히 그들 사이에서 `pull`이 필요합니다.

## 이름

패키지는 `@xiangyixie/teamlead`로 배포됩니다. npm에는 이미
`dsh-super-agent`가 있고, scope 없는 이름과 너무 비슷해서, 프로젝트 이름을 바꾸는 대신
scope로 이름을 지켰습니다. 도구 이름은 그대로입니다.
`superagent_*`(`superagent_memory`는 0.10에서 증분적으로 추가). 초기 작업명은 `dsh-longhaul`이고 도구 접두사는 `longhaul_*`였습니다.
결코 배포된 적이 없어서 옛 이름은 어디에도 존재하지 않고,
별칭 계층도 없습니다. `longhaul_start`를 호출하는 오래된 조각을 찾았다면,
접두사만 바꾸면 됩니다. 인자는 바뀌지 않았습니다.

## 개발

```bash
npm test        # node:test, fake store and fake child spawner, no network
npm pack        # inspect what would ship
```

"배포 가능"이 무엇을 뜻하는지는 체크 가능한 행들로
[docs/DONE.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/DONE.md)에 적혀 있으며, 그중 대부분의 항목이 가리키는 실제 호스트 실행 기록은
[docs/e2e-2026-11-14.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e-2026-11-14.md)에 있습니다.

코드 배치: `lib/index.js`(플러그인, 도구 schema, run 포매팅),
`lib/orchestrator.js`(정렬, 재시도, 예산, 취소, resume),
`lib/store.js`(원자적 run 파일, 취소 표시, 격리),
`lib/errors.js`(읽기 쉬운 오류 텍스트), `lib/usage.js`(세션 로그 파싱),
`lib/control.js`(선택적 로컬 HTTP 인터페이스).

## 라이선스

MIT. Copyright (c) 2026 Admire (LittleChenLiya). [LICENSE](LICENSE)를 참고하세요.

npm scope `@xiangyixie`와 GitHub 계정 `LittleChenLiya`은 같은
저자입니다.
