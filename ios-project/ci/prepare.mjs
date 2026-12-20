// 새벽종 iOS: CI 체크아웃 안에서만 빌드 번호와 (서명 시) 수동 서명 설정을 넣음. Genie ci/genie-ios/prepare.mjs 방식.
// Usage: node prepare.mjs <projectRoot> <buildNumber> [teamId profileUuid]   (team/profile 없으면 서명 없는 점검)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , root, buildNumber, teamId, profileUuid] = process.argv;
const BUNDLE = 'com.saebyeokjong.app';
const die = (m) => { console.error(`PREPARE_FAIL ${m}`); process.exit(1); };
if (!/^\d+$/.test(buildNumber || '')) die('BUILD_NUMBER');
const signed = Boolean(teamId && profileUuid);
if (signed && (!/^[A-Z0-9]{10}$/.test(teamId) || !/^[0-9a-fA-F-]{36}$/.test(profileUuid))) die('SIGNING_ARGS');

const pbxPath = join(root, 'ios/App/App.xcodeproj/project.pbxproj');
let pbx = readFileSync(pbxPath, 'utf8');
let touched = 0;
pbx = pbx.replace(/buildSettings = \{([^{}]*?PRODUCT_BUNDLE_IDENTIFIER = [^;]+;[^{}]*?)\};/g, (_, body) => {
  touched++;
  if (!body.includes(`PRODUCT_BUNDLE_IDENTIFIER = ${BUNDLE};`)) die('BUNDLE_ID');
  let b = body.replace(/CURRENT_PROJECT_VERSION = [^;]+;/, `CURRENT_PROJECT_VERSION = ${buildNumber};`);
  if (signed) {
    b = b.replace(/CODE_SIGN_STYLE = [^;]+;/, 'CODE_SIGN_STYLE = Manual;')
      .replace(/\n(\s*)CODE_SIGN_STYLE = Manual;/, `\n$1CODE_SIGN_STYLE = Manual;\n$1DEVELOPMENT_TEAM = ${teamId};\n$1PROVISIONING_PROFILE_SPECIFIER = "${profileUuid}";\n$1"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "Apple Distribution";`);
  }
  return `buildSettings = {${b}};`;
});
if (touched !== 2) die(`TARGET_CONFIGS_${touched}`);
if (!pbx.includes('MARKETING_VERSION = 1.0.0;') || !pbx.includes('TARGETED_DEVICE_FAMILY = 1;')) die('PROJECT_SETTINGS');
writeFileSync(pbxPath, pbx);
console.log(`PREPARE_OK bundle=${BUNDLE} version=1.0.0 build=${buildNumber} signed=${signed}`);
