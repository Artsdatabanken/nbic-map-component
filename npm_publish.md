# Publish to npm

Releases are published manually. Run the steps on an updated `main` with no uncommitted changes.

1. Log in: `npm login`
2. Install exactly what the lock file says: `npm ci`
3. Check the code: `npm run lint`, `npm run typecheck` and `npm test`
4. Set the version. This also creates a commit and a tag:
   - `npm version patch` for fixes only
   - `npm version minor` for new features, or when apps have to change something, such as a higher minimum version of OpenLayers
5. Check which files will be included: `npm pack --dry-run`
6. Publish: `npm publish --access public`
7. Push the version commit and the tag: `git push --follow-tags`
