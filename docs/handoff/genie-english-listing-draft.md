# 결정해지니 영어판 · App Store 초안 (en-US)

아직 등록·공개하지 않은 문구. 한국어판 심사를 영어판 때문에 늦추지 않는다. 동일 앱에 영어를 추가하고 별도 앱 레코드나 번들 ID를 만들지 않는다. "Genie"는 작업용 영어 표기이며 실제 스토어 이름은 중복 확인 후 선택한다.

- Display name candidate: Genie: Decision Helper
- Subtitle: Pick between two options
- Keywords: decision,choices,compare,pick,everyday,options,pros,cons,helper
- Description:

Not sure what to eat, what to do this weekend, or which option to choose? Genie helps you compare two options and make a choice based on what matters to you.

• Enter two options and choose what matters most to you.
• See one recommendation and why it fits your criteria.
• Save a draft and pick it up later.

Genie helps you think through a choice. The final decision is yours.

## 영어판 검증 기준
1. 영어 기기에서 첫 화면·결정 입력·추천 이유·기록·공유 링크·신고/차단·개인정보/계정 삭제까지 영어로 동작한다. 한국어 기기는 현재 문구를 유지한다.
2. 영어 답변 생성은 영어 화면에서만 요청하며, 이전 앱은 기존 한국어 응답과 호환된다. AI 전송 고지와 동의 문구도 동일 언어다.
3. 실제 영어 화면으로 스크린샷을 촬영한 뒤 English (U.S.) 스토어 문구를 등록한다. 데이터 삭제와 검증이 끝나기 전 스토어 기능을 완료라고 설명하지 않는다.

## Bilingual implementation contract (after Korean 1.0)

- Start on a separate branch from the verified Korean release candidate. Do not change the Korean review build or submit an English listing before the app supports English.
- Update the server first: the current strict `vs-decide` request accepts only `a`, `b`, and `note`. Accept an optional locale whose only valid values are `ko` and `en`; omission preserves the existing Korean behavior. Reject other inputs under the existing validation behavior. Keep the existing response shape, safety handling, and storage behavior. Test server compatibility in isolation before any deployment. Do not let a client send the field before its server supports it.
- Translate decision criteria by their stable IDs. Preserve choices and free-text notes as entered. Any localized criterion added to the outgoing note must appear verbatim in the consent preview, in both normal and Quick modes, including at the current length limit. Do not send the request without consent.
- New recommendations match the selected locale. Reopened and shared decisions show the original saved reason, not an inferred translation. English UI must not promise translated history.
- Use the device's supported preferred language for the initial UI; preserve Korean as the fallback. Check English accessibility labels, help, privacy and consent text, and `lang`. Capture real English screens for English (U.S.) storefront metadata before submission.

| Verification case | Expected result |
| --- | --- |
| Older Korean client omits locale | Existing request and Korean recommendation still work |
| English client explicitly requests English after server upgrade | English UI, truthful consent preview and English new recommendation |
| Previously saved Korean decision reopened on English UI | English controls; original Korean reason unchanged |
| English recipient opens a Korean decision via shared link | Shared decision still loads; original reason preserved |
| Unsupported or malformed locale | Rejected without calling the model |
| Korean and English crisis input | Existing safety behavior preserved; localized help checked before release |

Source: [strict request schema and fixed Korean prompt](https://github.com/jmpark0611-art/bestchoice/blob/4e62b6b897dc91309b13a591dbf523d3e7f82412/supabase/functions/vs-decide/index.ts#L10-L39), [criterion note composition](https://github.com/jmpark0611-art/bestchoice/blob/4e62b6b897dc91309b13a591dbf523d3e7f82412/web/src/lib/decisionCriteria.ts#L1-L45), [Apple storefront localization](https://developer.apple.com/help/app-store-connect/manage-app-information/localize-app-information/). This is an implementation and verification plan, not a tested or deployed locale change.
