# @uniweb/sdk

The Solution Development Kit: what a Uniweb foundation uses to build a site's web app on its
Application Engine, the site's `backend` service.

With the engine, a site's members sign in, keep their own entries and share them, buy what the site
sells, and read their inbox. A foundation builds every screen they use with this package and the
site's `blueprint.yml`, in the developer's words: it writes no routes, tokens or fetch code. The
package is imported like `@uniweb/kit`, bundled into the foundation, and tree-shaken to what the
foundation uses. On a site without an engine, it does nothing.

The first release is in development and not on npm yet.

## License

Apache-2.0
