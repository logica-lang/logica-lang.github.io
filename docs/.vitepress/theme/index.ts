// https://vitepress.dev/guide/custom-theme
import { h } from 'vue'
import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import './style.css'
import ContributorsList from '../components/ContributorsList.vue'
import Publication from '../components/Publication.vue'
import GitHubStars from '../components/GitHubStars.vue'
import LogicaAssistant from '../components/LogicaAssistant.vue'

export default {
  extends: DefaultTheme,
  Layout: () => {
    return h(DefaultTheme.Layout, null, {
      // https://vitepress.dev/guide/extending-default-theme#layout-slots
      'nav-bar-content-after': () => h(GitHubStars),
      'layout-bottom': () => h(LogicaAssistant)
    })
  },
  enhanceApp({ app, router, siteData }) {
    app.component('ContributorsList', ContributorsList)
    app.component('Publication', Publication)
    app.component('GitHubStars', GitHubStars)
  },
  setup() {
    if (typeof document !== 'undefined') {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta3/css/all.min.css';
      document.head.appendChild(link);
    }
  }
} satisfies Theme
