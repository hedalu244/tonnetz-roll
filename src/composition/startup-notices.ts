import type { ConfigIssue } from '../application/config';

const preferenceTargets: Readonly<Record<string, string>> = {
  headAfterInsert: '入力後の編集ヘッド',
  snapEnabled: 'スナップ',
  grid: 'グリッド',
  followPlayback: '追従',
  metronomeEnabled: 'メトロノーム',
  pasteToSourceTrack: 'コピー元のトラックに貼り付け',
  velocityLaneVisible: 'ベロシティ',
};

const pathTargets: readonly Readonly<{ prefix: string; target: string }>[] =
  Object.freeze([
    { prefix: 'sound', target: '音とMIDI機器' },
    { prefix: 'tonnetzShape', target: 'トネッツ図の形' },
    { prefix: 'tonnetzDisplay', target: 'トネッツ図の表示' },
    { prefix: 'tonnetzDeformation', target: 'トネッツ図の変形' },
    { prefix: 'layout.tonnetzFifthsStart', target: 'トネッツ図の綴り' },
    { prefix: 'layout', target: '領域の大きさと表示' },
    { prefix: 'keymap', target: '操作設定のキー割当' },
    { prefix: 'mouse.bindings', target: '操作設定のマウス割当' },
    { prefix: 'mouse.gestureModifiers', target: '操作設定のマウス割当' },
    { prefix: 'mouse.editing', target: '操作設定の編集動作' },
    { prefix: 'mouse.navigation', target: '操作設定の視点操作' },
    { prefix: 'mouse', target: '操作設定' },
    { prefix: 'appearance', target: '配色' },
    ...Object.entries(preferenceTargets).map(([key, target]) => ({
      prefix: `preferences.${key}`,
      target,
    })),
    { prefix: 'preferences', target: 'ツールバーの設定' },
  ]);

function targetFor(
  path: string,
): Readonly<{ prefix: string; target: string }> | undefined {
  return pathTargets
    .filter(({ prefix }) => path === prefix || path.startsWith(`${prefix}.`))
    .sort((left, right) => right.prefix.length - left.prefix.length)[0];
}

function noticeParts(issue: ConfigIssue): Readonly<{
  heading: string;
  message: string;
}> {
  if (issue.code === 'InvalidConfig' || issue.code === 'UnknownVersion')
    return {
      heading: '保存した設定を読み込めないため、すべて既定値で起動しました。',
      message: issue.message,
    };
  const matched = targetFor(issue.path);
  if (issue.code === 'UnknownKey')
    return {
      heading: matched
        ? `保存した設定の${matched.target}に未知の項目があり、無視しました。`
        : '保存した設定に未知の項目があり、無視しました。',
      message: '',
    };
  const target = matched?.target ?? '';
  const wholeTarget = matched !== undefined && issue.path === matched.prefix;
  return {
    heading: target
      ? wholeTarget
        ? `保存した設定の${target}を既定値に戻しました。`
        : `保存した設定の${target}の一部を既定値に戻しました。`
      : '保存した設定の一部を既定値に戻しました。',
    message: issue.message,
  };
}

export function startupConfigNotices(
  issues: readonly ConfigIssue[],
): readonly string[] {
  const groups = new Map<string, { heading: string; messages: string[] }>();
  for (const issue of issues) {
    const parts = noticeParts(issue);
    const key = parts.heading;
    const group = groups.get(key) ?? {
      heading: parts.heading,
      messages: [],
    };
    if (parts.message.length > 0 && !group.messages.includes(parts.message))
      group.messages.push(parts.message);
    groups.set(key, group);
  }
  return Object.freeze(
    [...groups.values()].map(({ heading, messages }) =>
      messages.length === 0 ? heading : `${heading} ${messages.join(' ')}`,
    ),
  );
}
