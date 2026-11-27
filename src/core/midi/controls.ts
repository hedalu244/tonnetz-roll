export type MidiControlMessage =
  | Readonly<{ type: 'control-change'; controller: number; value: number }>
  | Readonly<{ type: 'program-change'; program: number }>
  | Readonly<{ type: 'pitch-bend'; value: number }>;

type ParameterSelection = Readonly<{ msb: number; lsb: number }>;

function controlChange(controller: number, value: number): MidiControlMessage {
  return Object.freeze({ type: 'control-change', controller, value });
}

function selectedParameterKey(
  kind: 'rpn' | 'nrpn',
  selection: ParameterSelection,
): string {
  return `data:${kind}:${selection.msb}:${selection.lsb}`;
}

// 同じ項目の値は後から当てる値で置き換わり、CC121より前の更新は先に当たる順を保つ。
// プログラムはその時点のバンクを読むため、バンク値をプログラム項目へ含めて後続の変更と分ける。
// パラメータ値は選択後のCC6・CC38で決まるため、各値を選択とデータの組にして当て直す。
// SF2のNRPNはCC98を累積して生成子を選ぶので、累積を作り直すCC98の列ごと残す。
export function compactMidiControls(
  messages: readonly MidiControlMessage[],
): readonly MidiControlMessage[] {
  const items = new Map<string, readonly MidiControlMessage[]>();
  let bankMsb: number | null = null;
  let bankLsb: number | null = null;
  let rpn: ParameterSelection = { msb: 127, lsb: 127 };
  let nrpn: ParameterSelection = { msb: 127, lsb: 127 };
  let registered = true;
  let dataMsb = 0;
  let dataLsb = 0;
  let sf2Generator = 0;
  let sf2Selection: number[] = [];

  const setItem = (key: string, item: readonly MidiControlMessage[]) => {
    items.delete(key);
    items.set(key, Object.freeze([...item]));
  };
  const sf2SelectionMessages = (): MidiControlMessage[] => [
    controlChange(99, 120),
    ...sf2Selection.map((selected) => controlChange(98, selected)),
  ];

  for (const message of messages) {
    if (message.type === 'program-change') {
      const programItem: MidiControlMessage[] = [];
      if (bankMsb !== null) programItem.push(controlChange(0, bankMsb));
      if (bankLsb !== null) programItem.push(controlChange(32, bankLsb));
      programItem.push(
        Object.freeze({ type: 'program-change', program: message.program }),
      );
      setItem('program', programItem);
      items.delete('cc:0');
      items.delete('cc:32');
      continue;
    }

    if (message.type === 'pitch-bend') {
      setItem('pitch-bend', [Object.freeze({ ...message })]);
      continue;
    }

    const { controller, value } = message;
    if (controller === 0 || controller === 32) {
      if (controller === 0) bankMsb = value;
      else bankLsb = value;
      setItem(`cc:${controller}`, [controlChange(controller, value)]);
      continue;
    }

    if (controller === 101 || controller === 100) {
      rpn = {
        msb: controller === 101 ? value : rpn.msb,
        lsb: controller === 100 ? value : rpn.lsb,
      };
      registered = true;
      dataMsb = 0;
      dataLsb = 0;
      setItem(`cc:${controller}`, [controlChange(controller, value)]);
      continue;
    }

    if (controller === 99 || controller === 98) {
      nrpn = {
        msb: controller === 99 ? value : nrpn.msb,
        lsb: controller === 98 ? value : nrpn.lsb,
      };
      registered = false;
      dataMsb = 0;
      dataLsb = 0;
      if (controller === 99) {
        sf2Generator = 0;
        sf2Selection = [];
        setItem(`cc:${controller}`, [controlChange(controller, value)]);
      } else {
        if (nrpn.msb === 120) {
          if (sf2Generator % 100 !== 0) {
            sf2Generator = 0;
            sf2Selection = [];
          }
          if (value === 100) sf2Generator += 100;
          else if (value === 101) sf2Generator += 1000;
          else if (value === 102) sf2Generator += 10000;
          else if (value < 100) sf2Generator += value;
          sf2Selection.push(value);
          setItem('cc:98', sf2SelectionMessages());
          items.delete('cc:99');
        } else {
          setItem(`cc:${controller}`, [controlChange(controller, value)]);
        }
      }
      continue;
    }

    if (controller === 6 || controller === 38) {
      if (controller === 6) dataMsb = value;
      else dataLsb = value;
      const kind = registered ? 'rpn' : 'nrpn';
      const selection = registered ? rpn : nrpn;
      if (selection.msb === 127 && selection.lsb === 127) continue;

      const selectorMsb = registered ? 101 : 99;
      const selectorLsb = registered ? 100 : 98;
      const isSf2 = !registered && selection.msb === 120;
      let selector: MidiControlMessage[];
      if (!isSf2)
        selector = [
          controlChange(selectorMsb, selection.msb),
          controlChange(selectorLsb, selection.lsb),
        ];
      // CC98を先に戻すと、続くCC99=120が累積を0にし、後続NRPN用の生値も保つ。
      else if (sf2Selection.length === 0)
        selector = [controlChange(98, nrpn.lsb), controlChange(99, 120)];
      else selector = sf2SelectionMessages();
      setItem(
        isSf2
          ? `data:sf2:${sf2Generator}`
          : selectedParameterKey(kind, selection),
        [...selector, controlChange(6, dataMsb), controlChange(38, dataLsb)],
      );
      items.delete(`cc:${selectorMsb}`);
      items.delete(`cc:${selectorLsb}`);
      continue;
    }

    if (controller === 121) {
      rpn = { msb: 127, lsb: 127 };
      nrpn = { msb: 127, lsb: 127 };
      dataMsb = 0;
      dataLsb = 0;
      sf2Generator = 0;
      sf2Selection = [];
      setItem('cc:121', [controlChange(controller, value)]);
      continue;
    }

    setItem(`cc:${controller}`, [controlChange(controller, value)]);
  }

  return Object.freeze([...items.values()].flatMap((item) => [...item]));
}
