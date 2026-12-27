// Catches render errors from whatever it wraps, so one broken tool shows a
// message in place instead of blanking the whole app. Class component:
// error boundaries have no hook equivalent.
import { Component, type ReactNode } from "react";
import { Notice } from "./controls.tsx";

type ErrorLabels = { title: string; message: string; home: string };

type Props = { labels: ErrorLabels; homeHref: string; children: ReactNode };
type State = { failed: boolean };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { labels, homeHref } = this.props;
    return (
      <div className="tool-crash">
        <Notice tone="error">{labels.title} {labels.message}</Notice>
        <a className="button" href={homeHref}>{labels.home}</a>
      </div>
    );
  }
}
