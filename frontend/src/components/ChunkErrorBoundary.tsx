import { Component, type ReactNode } from 'react';
import { Button } from './ui/button';

interface Props {
  children: ReactNode;
  message: string;
  fallbackLabel: string;
  onFallback: () => void;
  onRetry: () => void;
}

export class ChunkErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('Lazy chunk failed to load', error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const { message, fallbackLabel, onFallback, onRetry } = this.props;
    return (
      <div role="alert" className="chunk-error">
        <p>{message}</p>
        <div className="chunk-error__actions">
          <Button variant="outline" onClick={onFallback}>
            {fallbackLabel}
          </Button>
          <Button
            onClick={() => {
              this.setState({ failed: false });
              onRetry();
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }
}
