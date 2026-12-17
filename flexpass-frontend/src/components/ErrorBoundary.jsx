// Если страница упала с ошибкой, показываем понятное сообщение вместо пустого экрана.
// В React это умеет только компонент-класс. resetKey (адрес страницы) поменялся — сообщение убираем и пробуем снова.
import { Component } from "react";
import { t } from "../i18n/index.js";

export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(error, info.componentStack);
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="container">
        <div className="card error-box">
          <b>{t("fatal.broken")}</b><br />{this.state.error.message}<br />
          <button className="btn" style={{ marginTop: 12 }} onClick={() => window.location.reload()}>{t("fatal.reload")}</button>
        </div>
      </main>
    );
  }
}
