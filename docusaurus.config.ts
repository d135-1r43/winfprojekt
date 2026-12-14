import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import type {Plugin} from '@docusaurus/types';
// Ergänzt webpacks Configuration-Typ um devServer (nur Typen, zur Laufzeit entfernt)
import type {} from 'webpack-dev-server';
import {cp, readdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

// Code-Farben wie die <pre>-Blöcke der Präsentation: Indigo-Grund in beiden Modi
const winfCode: typeof prismThemes.dracula = {
  plain: {color: '#e9e2f5', backgroundColor: '#201040'},
  styles: [
    {types: ['comment', 'prolog', 'doctype', 'cdata'], style: {color: '#9080b0', fontStyle: 'italic'}},
    {types: ['keyword', 'builtin', 'important', 'atrule', 'selector'], style: {color: '#ffd0e0'}},
    {types: ['string', 'char', 'inserted', 'url', 'regex'], style: {color: '#c8e090'}},
    {types: ['attr-name', 'annotation', 'decorator', 'property', 'tag'], style: {color: '#ffc0a0'}},
    {types: ['number', 'boolean', 'constant', 'symbol', 'class-name', 'function'], style: {color: '#b0a0d0'}},
    {types: ['punctuation', 'operator'], style: {color: '#c8bce0'}},
    {types: ['deleted'], style: {color: '#ff8fb0'}},
    {types: ['variable', 'parameter'], style: {color: '#e9e2f5'}},
  ],
};

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

// Übernimmt die Präsentationen aus /slides nach build/slides.
// Im Repo verweisen sie auf ../static/img, damit sie auch direkt geöffnet
// funktionieren; im Build liegen die Bilder unter /img.
function slidesPlugin(): Plugin {
  return {
    name: 'slides',
    // npm start: Folien unverändert ausliefern, ../static/img dafür mit bedienen
    configureWebpack(_config, isServer) {
      if (isServer) return {};
      return {
        devServer: {
          static: [
            {directory: path.resolve('slides'), publicPath: '/slides', watch: true},
            {directory: path.resolve('static'), publicPath: '/static', watch: false},
          ],
        },
      };
    },
    async postBuild({siteDir, outDir}) {
      const source = path.join(siteDir, 'slides');
      const target = path.join(outDir, 'slides');
      await cp(source, target, {recursive: true});
      for (const file of await readdir(target, {recursive: true})) {
        if (!file.endsWith('.html')) continue;
        const html = path.join(target, file);
        const content = await readFile(html, 'utf8');
        await writeFile(html, content.replaceAll('../static/img/', '../img/'));
      }
    },
  };
}

const config: Config = {
  title: 'WInf Projekt',
  tagline: 'Dokumentation für Studierende BA/MA der Technischen Hochschule Ingolstadt',
  favicon: 'img/code-parakeet.svg',

  future: {
    v4: true,
  },

  url: 'https://winfprojekt.de',
  baseUrl: '/',

  organizationName: 'd135-1r43',
  projectName: 'winfprojekt',

  onBrokenLinks: 'throw',

  stylesheets: [
    'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,800&family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=JetBrains+Mono:wght@400;600&display=swap',
  ],

  headTags: [
    // Schriften wie in slides/architektur.html
    {
      tagName: 'link',
      attributes: {rel: 'preconnect', href: 'https://fonts.googleapis.com'},
    },
    {
      tagName: 'link',
      attributes: {rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous'},
    },
    // Privacy-friendly analytics by Plausible
    {
      tagName: 'script',
      attributes: {
        async: 'true',
        src: 'https://plausible.herhoffer.net/js/pa-gPANtW_etKDJeIbsdDvBf.js',
      },
    },
    {
      tagName: 'script',
      attributes: {},
      innerHTML:
        'window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init()',
    },
  ],

  i18n: {
    defaultLocale: 'de',
    locales: ['de'],
  },

  markdown: {
    mermaid: true,
  },

  themes: [
    '@docusaurus/theme-mermaid',
    [
      '@easyops-cn/docusaurus-search-local',
      {
        hashed: true,
        language: ['de', 'en'],
        highlightSearchTermsOnTargetPage: true,
        explicitSearchResultPath: true,
      },
    ],
  ],

  plugins: [slidesPlugin],

  clientModules: ['./src/clientModules/spotlight.ts'],

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          editUrl: 'https://github.com/d135-1r43/winfprojekt/tree/main/',
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    // Replace with your project's social card
    image: 'img/development-software-09-teamwork-videoconferencing.png',
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: 'WInf Projekt',
      logo: {
        alt: 'Code Parakeet',
        src: 'img/code-parakeet.svg',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'methodik',
          position: 'left',
          label: 'Methodik',
        },
        {
          type: 'docSidebar',
          sidebarId: 'technik',
          position: 'left',
          label: 'Technik',
        },
        {
          href: 'https://github.com/d135-1r43/winfprojekt',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Markus Herhoffer',
          items: [
            {
              label: 'herhoffer.net',
              href: 'https://herhoffer.net',
            },
            {
              label: 'GitHub',
              href: 'https://github.com/d135-1r43',
            },
            {
              label: 'explore.de',
              href: 'https://explore.de',
            },
          ],
        },
        {
          title: 'Hochschule',
          items: [
            {
              label: 'Technische Hochschule Ingolstadt',
              href: 'https://www.thi.de',
            },
          ],
        },
        {
          title: 'Projekt',
          items: [
            {
              label: 'GitHub Repository',
              href: 'https://github.com/d135-1r43/winfprojekt',
            },
          ],
        },
      ],
      copyright: `© ${new Date().getFullYear()} <a href="https://herhoffer.net" target="_blank" rel="noopener noreferrer">Markus Herhoffer</a>`,
    },
    prism: {
      theme: winfCode,
      darkTheme: winfCode,
      additionalLanguages: ['java'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
