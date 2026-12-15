/* Local stand-in for the Claude Design canvas runtime (support.js is supplied by the canvas at serve time and is not
   part of the export). It does only what these artboards need to render offline: moves <helmet> into <head>, renders
   the <x-dc> template from the artboard's renderVals() ({{holes}}, <sc-if>, <sc-for>, onClick="{{fn}}",
   ref="{{fn}}"), re-renders on setState(), and mounts <dc-import name="X"> components from X.dc.html with their
   attributes as props. Opened from file://, it points the root-absolute /_blob/ paths at the export's _blob folder. */
(function () {
  var BLOB_ROOT = location.protocol === 'file:' && document.currentScript ? new URL('../_blob/', document.currentScript.src).href : null;
  var HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g;
  var ONE = /^\{\{\s*([\w$.]+)\s*\}\}$/;
  var headDone = {};

  window.DCLogic = class DCLogic {
    constructor(props) { this.props = props || {}; }
    setState(patch) {
      this.state = Object.assign({}, this.state, typeof patch === 'function' ? patch(this.state || {}) : patch);
      if (this.__render) this.__render();
    }
  };

  function lookup(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, scope);
  }
  function fill(text, scope) {
    return text.replace(HOLE, function (_, k) { var v = lookup(scope, k); return v == null ? '' : String(v); });
  }
  function camel(name) { return name.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); }); }

  function moveHead(helmet, key) {
    if (!helmet) return;
    if (!headDone[key]) {
      Array.prototype.slice.call(helmet.childNodes).forEach(function (n) { document.head.appendChild(n); });
      headDone[key] = true;
    }
    helmet.remove();
  }
  function classOf(scriptText) {
    if (!scriptText) return null;
    try { return new Function('DCLogic', scriptText + '\nreturn Component;')(window.DCLogic); } catch (e) { console.error('dc script', e); return null; }
  }
  function loadComponent(name) {
    var cache = loadComponent.cache || (loadComponent.cache = {});
    if (cache[name]) return cache[name];
    var xhr = new XMLHttpRequest();
    xhr.open('GET', name + '.dc.html', false);
    xhr.send();
    var doc = new DOMParser().parseFromString(xhr.responseText, 'text/html');
    doc.querySelectorAll('link[rel=stylesheet]').forEach(function (l) {
      var href = l.getAttribute('href');
      if (!document.querySelector('link[rel=stylesheet][href="' + href + '"]')) document.head.appendChild(document.importNode(l, true));
    });
    var root = doc.querySelector('x-dc');
    moveHead(root.querySelector('helmet'), name);
    var s = doc.querySelector('script[data-dc-script]');
    var tpl = document.createDocumentFragment();
    Array.prototype.slice.call(root.childNodes).forEach(function (n) { tpl.appendChild(document.importNode(n, true)); });
    return (cache[name] = { tpl: tpl, C: classOf(s && s.textContent) });
  }

  function Mount(host, tpl, C, props) {
    this.host = host; this.tpl = tpl; this.children = new Map();
    this.inst = C ? new C(props) : { props: props, renderVals: function () { return {}; } };
    this.inst.props = props;
    this.inst.__render = this.render.bind(this);
  }
  Mount.prototype.render = function () {
    var vals = {};
    try { vals = this.inst.renderVals() || {}; } catch (e) { console.error('dc render', e); }
    var refs = [];
    var frag = document.createDocumentFragment();
    this.build(this.tpl, frag, vals, refs);
    this.host.replaceChildren(frag);
    refs.forEach(function (r) { try { r[0](r[1]); } catch (e) { console.error('dc ref', e); } });
    if (BLOB_ROOT) localBlobs(this.host);
    retypeBlobs(this.host);
  };
  Mount.prototype.build = function (src, out, scope, refs) {
    var self = this;
    Array.prototype.slice.call(src.childNodes).forEach(function (n) {
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(fill(n.nodeValue, scope))); return; }
      if (n.nodeType !== 1) return;
      var tag = n.localName;
      if (tag === 'sc-if') { if (lookup(scope, (ONE.exec(n.getAttribute('value') || '') || [])[1] || '')) self.build(n, out, scope, refs); return; }
      if (tag === 'sc-for') {
        var list = lookup(scope, (ONE.exec(n.getAttribute('list') || '') || [])[1] || '') || [];
        var as = n.getAttribute('as') || 'item';
        list.forEach(function (item, i) { var s = Object.create(scope); s[as] = item; s.$index = i; self.build(n, out, s, refs); });
        return;
      }
      if (tag === 'dc-import') { out.appendChild(self.importChild(n, scope)); return; }
      var el = n.cloneNode(false);
      Array.prototype.slice.call(n.attributes).forEach(function (a) {
        if (a.name.indexOf('hint-') === 0) { el.removeAttribute(a.name); return; }
        HOLE.lastIndex = 0;
        if (!HOLE.test(a.value)) return;
        var m = ONE.exec(a.value);
        var v = m ? lookup(scope, m[1]) : null;
        if (m && typeof v === 'function') {
          el.removeAttribute(a.name);
          if (a.name === 'ref') refs.push([v, el]);
          else if (a.name.indexOf('on') === 0) el.addEventListener(a.name.slice(2), v);
          return;
        }
        if (m && v == null) { el.removeAttribute(a.name); return; }
        el.setAttribute(a.name, m ? String(v) : fill(a.value, scope));
      });
      self.build(n.localName === 'template' ? n.content : n, el, scope, refs);
      out.appendChild(el);
    });
  };
  Mount.prototype.importChild = function (n, scope) {
    var props = {};
    Array.prototype.slice.call(n.attributes).forEach(function (a) {
      if (a.name === 'name' || a.name.indexOf('hint-') === 0) return;
      var m = ONE.exec(a.value);
      props[camel(a.name)] = m ? lookup(scope, m[1]) : fill(a.value, scope);
    });
    var size = (n.getAttribute('hint-size') || '100%,100%').split(',');
    var child = this.children.get(n);
    if (!child) {
      var host = document.createElement('div');
      host.style.cssText = 'position:relative;width:' + size[0] + ';height:' + size[1];
      var comp = loadComponent(n.getAttribute('name'));
      child = new Mount(host, comp.tpl, comp.C, props);
      this.children.set(n, child);
    }
    child.inst.props = props;
    child.render();
    return child.host;
  };

  function localBlobs(root) {
    Array.prototype.slice.call(root.querySelectorAll('[src^="/_blob/"], [style*="/_blob/"]')).forEach(function (el) {
      if (el.hasAttribute('src') && el.getAttribute('src').indexOf('/_blob/') === 0) el.setAttribute('src', BLOB_ROOT + el.getAttribute('src').slice(7));
      var st = el.getAttribute('style');
      if (st && st.indexOf('/_blob/') >= 0) el.setAttribute('style', st.replace(/(url\(\s*['"]?)\/_blob\//g, '$1' + BLOB_ROOT));
    });
  }

  /* Exported /_blob files have no extension, so a plain static server sends an SVG as octet-stream: re-type it. */
  function retypeBlobs(root) {
    Array.prototype.slice.call(root.querySelectorAll(BLOB_ROOT ? 'img[src^="' + BLOB_ROOT + '"]' : 'img[src^="/_blob/"]')).forEach(function (img) {
      function retype() {
        var xhr = new XMLHttpRequest(); /* not fetch: fetch refuses file:// */
        xhr.onload = function () {
          var t = xhr.responseText;
          if (/^\s*(<\?xml|<svg)/.test(t)) img.src = URL.createObjectURL(new Blob([t], { type: 'image/svg+xml' }));
        };
        xhr.open('GET', img.getAttribute('src'));
        xhr.send();
      }
      if (img.complete && img.naturalWidth === 0) retype(); else img.addEventListener('error', retype, { once: true });
    });
  }

  function run() {
    var root = document.querySelector('x-dc');
    if (!root) return;
    moveHead(root.querySelector('helmet'), location.pathname);
    var s = document.querySelector('script[data-dc-script]');
    var tpl = document.createDocumentFragment();
    Array.prototype.slice.call(root.childNodes).forEach(function (n) { tpl.appendChild(n); });
    var props = {};
    try {
      var spec = JSON.parse((s && s.getAttribute('data-props')) || '{}');
      Object.keys(spec).forEach(function (k) { if (k[0] !== '$' && spec[k] && 'default' in spec[k]) props[k] = spec[k].default; });
    } catch (e) { /* no defaults */ }
    new Mount(root, tpl, classOf(s && s.textContent), props).render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
