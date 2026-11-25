import { Component, type ReactNode } from "react";
import { ErrorState } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   A SCREEN THAT CRASHES SAYS SO (PAT-02, D27-400)

   Without this, one unexpected null in a bill row unmounted the whole
   PMS: a white page at the desk or the terminal, no menu, no message.
   It wraps the screen only (AppShell's <Outlet/>), so the menu and the
   top bar stay usable. Opening another screen (a new `path`) clears it.
   Not a `key`: that would remount every screen on every path change,
   tabs held in the address included, and lose what they hold.
   ══════════════════════════════════════════════════════════════════ */

interface Props { path: string; children: ReactNode }
interface State { error: unknown; path: string }

export class ScreenError extends Component<Props, State> {
  state: State = { error: null, path: this.props.path };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error("The screen stopped.") };
  }

  static getDerivedStateFromProps(props: Props, state: State) {
    return props.path === state.path ? null : { error: null, path: props.path };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorState
        title="Something went wrong on this screen"
        description={`${this.state.error instanceof Error ? this.state.error.message : String(this.state.error)} · Reload this screen, or choose another from the menu.`}
        onRetry={() => window.location.reload()}
      />
    );
  }
}
