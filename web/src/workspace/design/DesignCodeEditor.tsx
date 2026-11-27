import CodeMirror from "@uiw/react-codemirror";
import { EditorView } from "@codemirror/view";
import { html } from "@codemirror/lang-html";

// Created once: a new extension array or setup object on a render makes the editor reconfigure itself.
const EXTENSIONS = [html(), EditorView.lineWrapping];
const BASIC_SETUP = { lineNumbers: true, foldGutter: true, highlightActiveLine: true };

/** The inspector's code editor. DesignInspector loads it with the Code tab, so opening a design does not
 * download CodeMirror for people who never edit code. */
export function DesignCodeEditor(props: {
  value: string;
  theme: "light" | "dark";
  editable: boolean;
  readOnly?: boolean;
  onChange: (value: string) => void;
}) {
  return <CodeMirror value={props.value} theme={props.theme} extensions={EXTENSIONS} editable={props.editable} readOnly={props.readOnly} onChange={props.onChange} basicSetup={BASIC_SETUP} />;
}
