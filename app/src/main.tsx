import { render } from 'preact';
import { App } from './App';
import './styles.css';

void navigator.storage?.persist?.();
render(<App />, document.getElementById('app')!);
