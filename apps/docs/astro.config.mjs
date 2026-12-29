import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://jagreehal.github.io',
  base: '/autotel',
  integrations: [
    preact({ devtools: false }),
    starlight({
      title: 'autotel',
      /**
       * Use the `404.mdx` docs entry as the only `/404` route (via `[...slug]`).
       * Avoids a duplicate prerender attempt and the Astro “route conflict” warning.
       */
      disable404Route: true,
      favicon: '/favicon.svg',
      head: [
        {
          tag: 'meta',
          attrs: {
            property: 'og:image',
            content:
              'https://jagreehal.github.io/autotel/media/social-preview.png',
          },
        },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1280' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '640' } },
        {
          tag: 'meta',
          attrs: { name: 'twitter:card', content: 'summary_large_image' },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:image',
            content:
              'https://jagreehal.github.io/autotel/media/social-preview.png',
          },
        },
      ],
      components: {
        PageTitle: './src/components/PageTitle.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
        Hero: './src/components/SplashHero.astro',
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/jagreehal/autotel',
        },
      ],
      customCss: [
        '@fontsource-variable/inter',
        '@fontsource/jetbrains-mono',
        '@fontsource/jetbrains-mono/500.css',
        '@fontsource/jetbrains-mono/600.css',
        '@fontsource/jetbrains-mono/700.css',
        './src/styles/custom.css',
      ],
      sidebar: [
        {
          label: 'Getting Started',
          items: [
            { label: 'Introduction', slug: 'introduction' },
            { label: 'Quick Start', slug: 'quick-start' },
            { label: 'Examples', slug: 'examples' },
            { label: 'Configuration', slug: 'configuration' },
            { label: 'Local Stacks', slug: 'local-stacks' },
            { label: 'Collector', slug: 'collector' },
          ],
        },
        {
          label: 'Core Concepts',
          items: [
            { label: 'Architecture', slug: 'architecture' },
            { label: 'Agent Guide', slug: 'agent-guide' },
            { label: 'Keeping Costs Down', slug: 'costs' },
            { label: 'Telemetry Policies', slug: 'policies' },
            { label: 'Advanced', slug: 'advanced' },
          ],
        },
        {
          label: 'Frameworks',
          items: [
            { label: 'Express', slug: 'frameworks/express' },
            { label: 'Fastify', slug: 'frameworks/fastify' },
            { label: 'Hono', slug: 'frameworks/hono' },
            { label: 'NestJS', slug: 'frameworks/nestjs' },
            { label: 'Next.js', slug: 'frameworks/next' },
            { label: 'Nitro / Nuxt', slug: 'frameworks/nitro' },
            { label: 'TanStack Start', slug: 'frameworks/tanstack' },
            { label: 'Cloudflare Workers', slug: 'frameworks/cloudflare' },
            { label: 'Edge Runtimes', slug: 'frameworks/edge' },
            { label: 'Adapters', slug: 'frameworks/adapters' },
          ],
        },
        {
          label: 'Integrations',
          items: [
            {
              label: 'Auto-Instrumentation',
              slug: 'integrations/auto-instrumentation',
            },
            { label: 'Logging', slug: 'integrations/logging' },
            { label: 'Audit Logging', slug: 'integrations/audit' },
            { label: 'Security Observability', slug: 'integrations/security' },
            { label: 'Validation Telemetry', slug: 'integrations/validation' },
            { label: 'AWS', slug: 'integrations/aws' },
            { label: 'Amazon Bedrock', slug: 'integrations/bedrock' },
            { label: 'Kafka', slug: 'integrations/kafka' },
            { label: 'Prisma', slug: 'integrations/prisma' },
            { label: 'Effect', slug: 'integrations/effect' },
            { label: 'Drizzle ORM', slug: 'integrations/drizzle' },
            { label: 'Mongoose', slug: 'integrations/mongoose' },
            { label: 'MongoDB', slug: 'integrations/mongodb' },
            { label: 'Grafana Loki', slug: 'integrations/loki' },
            { label: 'MCP', slug: 'integrations/mcp' },
            { label: 'WebMCP', slug: 'integrations/webmcp' },
            { label: 'mcp-use', slug: 'integrations/mcp-use' },
            { label: 'Skybridge', slug: 'integrations/skybridge' },
            { label: 'Chrome Built-in AI', slug: 'integrations/builtin-ai' },
            { label: 'Langfuse', slug: 'integrations/langfuse' },
            { label: 'PostHog', slug: 'integrations/posthog' },
            { label: 'Sentry', slug: 'integrations/sentry' },
            { label: 'Join any frontend SDK', slug: 'integrations/join' },
            { label: 'Plugins', slug: 'integrations/plugins' },
            { label: 'Backends', slug: 'integrations/backends' },
            { label: 'Datadog', slug: 'integrations/datadog' },
            { label: 'Event Subscribers', slug: 'integrations/subscribers' },
            { label: 'EventCatalog', slug: 'integrations/eventcatalog' },
          ],
        },
        {
          label: 'Contracts',
          items: [
            { label: 'Data Contracts', slug: 'contracts/data-contracts' },
            { label: 'Telemetry Schema', slug: 'contracts/schema' },
            { label: 'Pact Evidence', slug: 'contracts/pact' },
            { label: 'Message Contracts', slug: 'contracts/message-contract' },
          ],
        },
        {
          label: 'Testing',
          items: [
            { label: 'Vitest', slug: 'testing/vitest' },
            { label: 'Playwright', slug: 'testing/playwright' },
          ],
        },
        {
          label: 'Tools',
          items: [
            { label: 'CLI', slug: 'tools/cli' },
            { label: 'Observability Map', slug: 'tools/map' },
            { label: 'Devtools', slug: 'tools/devtools' },
            { label: 'VS Code Extension', slug: 'tools/vscode' },
            { label: 'Terminal Viewer', slug: 'tools/terminal' },
            { label: 'Web SDK', slug: 'tools/web' },
            { label: 'Claude Code Skill', slug: 'tools/claude-code-skill' },
          ],
        },
        {
          label: 'Workflows',
          items: [
            { label: 'AI / LLM Workflows', slug: 'ai-workflows' },
            { label: 'AI-Assisted Observability', slug: 'ai-observability' },
          ],
        },
        {
          label: 'Guides',
          items: [
            { label: 'Migration from OpenTelemetry', slug: 'migration' },
            { label: 'Development', slug: 'development' },
          ],
        },
      ],
    }),
  ],
});
