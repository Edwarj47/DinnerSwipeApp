import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Button } from "@/components/Button";
import { useThemeColors } from "@/components/theme";
import { Block, moved, stepLabels, summarizeStep } from "./builder";
import { WorkoutField, useStyles } from "./ui";

function Actions({ label, index, length, onMove, onRemove, onDuplicate, canDuplicate }: {
  label: string; index: number; length: number; onMove: (offset: -1 | 1) => void;
  onRemove: () => void; onDuplicate: () => void; canDuplicate: boolean;
}) {
  const styles = useStyles();
  return <View style={styles.row}>
    <Button label="" icon="arrow-up" accessibilityLabel={"Move " + label + " earlier"} disabled={!index} onPress={() => onMove(-1)} />
    <Button label="" icon="arrow-down" accessibilityLabel={"Move " + label + " later"} disabled={index === length - 1} onPress={() => onMove(1)} />
    <Button label="" icon="copy-outline" accessibilityLabel={"Duplicate " + label} disabled={!canDuplicate} onPress={onDuplicate} />
    <Button label="" icon="trash-outline" variant="quiet-danger" accessibilityLabel={"Remove " + label} onPress={onRemove} />
  </View>;
}

export function WorkoutBlocks({ blocks, onChange, onEdit, count, disabled }: {
  blocks: Block[]; onChange: (blocks: Block[]) => void; onEdit: (block: number, index: number) => void; count: number; disabled: boolean;
}) {
  const styles = useStyles(), colors = useThemeColors();
  const [menu, setMenu] = useState("");
  function change(next: Block[]) { setMenu(""); onChange(next); }
  function more(key: string, label: string) {
    return <Button label="" icon="ellipsis-horizontal" variant="quiet" accessibilityLabel={"Options for " + label}
      onPress={() => setMenu(menu === key ? "" : key)} />;
  }
  return <View pointerEvents={disabled ? "none" : "auto"} style={{ gap: 12 }}>
    {blocks.map((block, i) => {
      const group = block.repeat !== undefined, label = "repeat " + (i + 1), key = String(i);
      function update(next: Block) { change(blocks.map((row, n) => n === i ? next : row)); }
      const controls = <Actions label={group ? label : "step " + (i + 1)} index={i} length={blocks.length}
        onMove={offset => change(moved(blocks, i, offset))} onRemove={() => change(blocks.filter((_, n) => n !== i))}
        canDuplicate={count + block.steps.length <= 50}
        onDuplicate={() => change([...blocks.slice(0, i + 1), block, ...blocks.slice(i + 1)])} />;
      return <View key={i} style={group ? { backgroundColor: colors.accentSoft, padding: 10, borderRadius: 8, gap: 8 } : undefined}>
        {group ? <>
          <View style={styles.row}>
            <Text style={[styles.title, styles.copy]}>Repeat</Text>
            <View style={{ width: 66 }}><WorkoutField label="Sets" accessibilityLabel={"Sets for " + label} value={block.repeat} editable={!disabled}
              keyboardType="number-pad" maxLength={3} onChangeText={repeat => update({ ...block, repeat })} /></View>
            {more(key, label)}
          </View>
          {menu === key ? controls : null}
        </> : null}
        {block.steps.map((step, j) => {
          const type = step.step_type ?? "exercise";
          const name = step.name || "Choose exercise", stepKey = key + ":" + j;
          const summary = summarizeStep(step);
          return <View key={j} style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.surface,
            borderWidth: 1, borderColor: colors.border, borderLeftWidth: 4, borderLeftColor: type === "rest" ? colors.muted : type === "exercise" ? colors.accent : colors.basil, borderRadius: 8 }}>
            <View style={[styles.row, { flexWrap: "nowrap" }]}>
              <Pressable accessibilityRole="button" accessibilityLabel={"Edit " + name} disabled={disabled}
                onPress={() => { setMenu(""); onEdit(i, j); }} style={[styles.copy, { gap: 2, minHeight: 54, justifyContent: "center" }]}>
                {name !== stepLabels[type] ? <Text style={styles.eyebrow}>{stepLabels[type]}</Text> : null}
                <Text style={styles.title}>{name}</Text>
                {summary ? <Text style={styles.muted}>{summary}</Text> : null}
                {step.notes ? <Text style={styles.muted}>{step.notes}</Text> : null}
              </Pressable>
              {more(stepKey, name)}
            </View>
            {menu === stepKey ? group ? <Actions label={name} index={j} length={block.steps.length} canDuplicate={count < 50}
              onMove={offset => update({ ...block, steps: moved(block.steps, j, offset) })}
              onRemove={() => block.steps.length === 1 ? change(blocks.filter((_, n) => n !== i))
                : update({ ...block, steps: block.steps.filter((_, n) => n !== j) })}
              onDuplicate={() => update({ ...block, steps: [...block.steps.slice(0, j + 1), step, ...block.steps.slice(j + 1)] })} /> : controls : null}
          </View>;
        })}
        {group ? <Button label="Add step to set" icon="add" variant="quiet" disabled={count >= 50 || disabled} onPress={() => onEdit(i, block.steps.length)} /> : null}
      </View>;
    })}
  </View>;
}
