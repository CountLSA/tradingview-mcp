/**
 * In-memory stand-in for TradingView's chart model, for evaluating the graphics-reading expressions of
 * src/core/data.js without a running TradingView. Each study lists its primitive collections as
 * { [collectionName]: { [mapKey]: items } } with items as an array of [id, rawObject].
 *
 * `nested` (default) models outer.get(mapKey).get(false)._primitivesDataById; `direct` models the
 * fallback outer.get(mapKey)._primitivesDataById that the table reader also accepts.
 */
import { runInNewContext } from 'node:vm';

export function fakeStudy({ id, name, collections, shape = 'nested' }) {
  const pc = {};
  for (const [collectionName, byKey] of Object.entries(collections)) {
    const outer = new Map();
    for (const [mapKey, items] of Object.entries(byKey)) {
      const coll = { _primitivesDataById: new Map(items) };
      outer.set(mapKey, shape === 'direct' ? coll : new Map([[false, coll]]));
    }
    pc[collectionName] = outer;
  }
  return { id: () => id, metaInfo: () => ({ description: name }), _graphics: { _primitivesCollection: pc } };
}

export function fakeDeps(studies) {
  const window = { TradingViewApi: { _activeChartWidgetWV: { value: () => ({ _chartWidget: {
    model: () => ({ model: () => ({ dataSources: () => studies }) }),
  } }) } } };
  // CDP evaluates with returnByValue, so the caller receives plain JSON values: mirror that here.
  return { evaluate: async expression => JSON.parse(JSON.stringify(runInNewContext(expression, { window }))) };
}
