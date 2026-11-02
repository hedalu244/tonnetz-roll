import { expect, test } from '@playwright/test';

test('custom sound colors keep source, swatch, and reset on one row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '配色' }).click();
  const dialog = page.getByRole('dialog', { name: '配色', exact: true });
  await dialog.getByLabel('音の配色').selectOption('custom');

  const targetNames = ['鍵盤', 'トネッツ', '背景', 'ノート', '共通発光'];
  for (const targetName of targetNames) {
    const card = dialog.getByRole('group', { name: targetName, exact: true });
    await card.getByLabel(`${targetName}の色源`).selectOption('solid');
    const swatch = card.getByRole('button', {
      name: `${targetName}の単色 の色を選ぶ`,
    });
    await expect(swatch).toBeVisible();
    await card.getByRole('button', { name: 'テーマの既定色に戻す' }).click();
  }

  for (const width of [320, 480, 768, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    for (const targetName of targetNames) {
      const card = dialog.getByRole('group', {
        name: targetName,
        exact: true,
      });
      const geometry = await card.evaluate((element) => {
        const source = element.querySelector('.appearance-target-main-row');
        const select = source?.querySelector('select');
        const color = element.querySelector('.appearance-target-color');
        const editor = element.querySelector('.appearance-color-editor');
        const name = element.querySelector('.appearance-color-name');
        const parentDialog = element.closest('dialog');
        if (!source || !select || !color || !editor || !name || !parentDialog)
          throw new Error('色源、色見本、色名がありません。');
        const sourceBounds = source.getBoundingClientRect();
        const selectBounds = select.getBoundingClientRect();
        const colorBounds = color.getBoundingClientRect();
        return {
          selectRight: selectBounds.right,
          colorLeft: colorBounds.left,
          colorRight: colorBounds.right,
          selectTop: selectBounds.top,
          colorTop: colorBounds.top,
          sourceBottom: sourceBounds.bottom,
          colorBottom: colorBounds.bottom,
          editorColumns: getComputedStyle(editor).gridTemplateColumns,
          nameDisplay: getComputedStyle(name).display,
          dialogWidth: parentDialog.scrollWidth,
          dialogClientWidth: parentDialog.clientWidth,
        };
      });
      expect(geometry.colorLeft).toBeGreaterThanOrEqual(
        geometry.selectRight - 1,
      );
      expect(geometry.colorTop).toBeGreaterThanOrEqual(geometry.selectTop - 1);
      expect(geometry.colorTop).toBeLessThanOrEqual(geometry.selectTop + 1);
      expect(geometry.colorBottom).toBeLessThanOrEqual(
        geometry.sourceBottom + 1,
      );
      expect(geometry.editorColumns.split(' ')).toHaveLength(1);
      expect(geometry.nameDisplay).toBe('none');
      expect(geometry.dialogWidth).toBeLessThanOrEqual(
        geometry.dialogClientWidth,
      );
    }
  }
});
