export function initializeHome(): void
export function displayTheme(theme: 'light' | 'dark'): void
export function displayDirectory(directory: {
  preview: true
  prompt: string
  components: Array<{ id: string, name: string, category: string, icon: string }>
  categories: Array<{ id: string, title: string }>
  recipes: Array<{ id: string, name: string }>
}): void
