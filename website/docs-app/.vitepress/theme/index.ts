import DefaultTheme from 'vitepress/theme'
import VPButton from 'vitepress/dist/client/theme-default/components/VPButton.vue'
import LifecycleTimeline from './components/LifecycleTimeline.vue'
import ReadingMode from '../../components/ReadingMode.vue'
import { provideReadingMode } from '../../components/reading-mode'
import { useData } from 'vitepress'
import type { Theme } from 'vitepress'
import { defineAsyncComponent, defineComponent, h, onMounted, onUnmounted } from 'vue'
import 'aiur-style/tokens.css'
import 'aiur-style/fonts.css'
import 'aiur-style/vitepress.css'
import './custom.css'
import '../../components/directory.css'

const GuideSidebar = defineAsyncComponent(() => import('../../components/GuideSidebar.vue'))
const Layout = defineComponent({
  setup() {
    const { page } = useData()
    const isV1 = provideReadingMode(page)
    let themeObserver: MutationObserver | undefined

    onMounted(() => {
      const persistVisibleTheme = () => {
        const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
        document.documentElement.dataset.theme = theme
        try {
          localStorage.setItem('aiur-theme', theme)
        } catch {}
      }

      persistVisibleTheme()
      themeObserver = new MutationObserver(persistVisibleTheme)
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    })

    onUnmounted(() => themeObserver?.disconnect())

    return () => h(DefaultTheme.Layout!, null, {
      'nav-bar-content-after': () => isV1.value ? h(ReadingMode) : null,
      'sidebar-nav-after': () => isV1.value ? h(GuideSidebar) : null
    })
  }
})

export default {
  extends: DefaultTheme,
  Layout,
  // VPButton carries scoped styles, so a hand-written `.VPButton` anchor in
  // markdown would render unstyled. Register the real component instead.
  enhanceApp({ app }) {
    app.component('VPButton', VPButton)
    app.component('LifecycleTimeline', LifecycleTimeline)
  }
} satisfies Theme
