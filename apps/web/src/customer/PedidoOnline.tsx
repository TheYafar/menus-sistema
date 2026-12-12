import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fmtBsFromUsd, fmtUsd, formatCents, temaCatalogo, type MenuOnlineDTO, type OrderDTO, type ProductDTO } from '@mesaqr/shared';
import { api, storage } from '../lib/api';
import { useData, useToast } from '../lib/hooks';
import { Sheet, Toast } from '../components/ui';
import { MenuBrowser } from '../ordering/MenuBrowser';
import { ProductSheet } from '../ordering/ProductSheet';
import { CartSheet } from '../ordering/CartSheet';
import { cartCount, cartTotal, toOrderInput, useCart, type CartLine } from '../ordering/cart';
import { Cargando } from '../components/Cargando';
import { waLink } from '../lib/externo';
import { useTemaCatalogo, useVistaPrevia } from './temaCatalogo';

type Tipo = 'RETIRO' | 'DELIVERY';
interface Cliente { name: string; phone: string; address: string; addressRef: string; zoneId: string }
const PAGOS = ['Efectivo $', 'Pago móvil', 'Punto de venta', 'Zelle', 'Efectivo Bs'];

/** Link de pedidos del local: el cliente pide para retirar o para delivery desde su teléfono. */
export function PedidoOnline() {
  const { slug = '' } = useParams();
  const nav = useNavigate();
  const menu = useData(() => api<MenuOnlineDTO>(`/public/l/${slug}`, { auth: false }), [slug]);
  const cart = useCart(`kf.online.${slug}`);
  const { toast, show } = useToast();
  const [picking, setPicking] = useState<{ product: ProductDTO; editing?: CartLine } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkout, setCheckout] = useState<{ note: string } | null>(null);
  // el último pedido de este teléfono (para volver al seguimiento)
  const ultimo = storage.get(`kf.ultimo.${slug}`);
  // vista previa dentro del panel (Ajustes → Diseño): el panel manda el diseño sin guardar
  const previa = useVistaPrevia();

  const m = menu.data;
  const tenant = m?.tenant ? { ...m.tenant, ...previa } : undefined;
  const tema = temaCatalogo(tenant?.catalogo);
  useTemaCatalogo(tenant ? tema : null, tenant?.primaryColor ?? null);
  useEffect(() => {
    if (tenant) document.title = tenant.shareTitle || `${tenant.name} · Pedidos`;
    // el local cambió su link: se muestra el actual (el viejo sigue funcionando)
    if (tenant && tenant.slug !== slug && !previa) nav(`/p/${tenant.slug}`, { replace: true });
  }, [tenant?.shareTitle, tenant?.name, tenant?.slug, slug, nav, previa]); // eslint-disable-line react-hooks/exhaustive-deps

  if (menu.loading) return <Cargando pantalla texto="Cargando menú…" />;
  if (!m || !tenant) {
    return (
      <div className="auth-wrap">
        <div className="auth-card" style={{ textAlign: 'center' }}>
          <h2>Este link no es válido</h2>
          <p className="muted" style={{ marginTop: 8 }}>Revisa que esté bien escrito o pídele el link al local.</p>
        </div>
      </div>
    );
  }
  const rate = tenant.rateBsCents;
  const portada = tenant.shareImageUrl;
  const envioDesde = m.deliveryEnabled && m.zones.length ? Math.min(...m.zones.map((z) => z.feeCents)) : null;
  const productos = m.categories.reduce((n, c) => n + c.products.length, 0);

  return (
    <div className={`cat cat-v-${tema.vista}`}>
      <header className={`cat-hero cat-hero-${tema.portada}${portada ? ' con-foto' : ''}`}>
        {portada && <img className="cat-hero-img" src={portada} alt="" />}
        <div className="cat-hero-in">
          <div className="cat-marca">
            {tenant.logoUrl
              ? <img className="cat-logo" src={tenant.logoUrl} alt={`Logo de ${tenant.name}`} />
              : <div className="cat-logo cat-logo-letra" aria-hidden="true">{tenant.name[0]}</div>}
            <div style={{ minWidth: 0 }}>
              <h1 className="cat-nombre">{tenant.name}</h1>
              {tenant.shareTitle && tenant.shareTitle !== tenant.name && <p className="cat-frase">{tenant.shareTitle}</p>}
            </div>
          </div>
          {tenant.shareDescription && <p className="cat-desc">{tenant.shareDescription}</p>}
          <div className="cat-chips">
            <span className={`cat-chip ${m.abierto ? 'abierto' : 'cerrado'}`}><i />{m.abierto ? 'Recibiendo pedidos' : 'Solo menú'}</span>
            {m.abierto && m.pickupEnabled && <span className="cat-chip">Retiro en el local</span>}
            {m.abierto && m.deliveryEnabled && <span className="cat-chip">Delivery{envioDesde != null ? ` desde ${fmtUsd(envioDesde)}` : ''}</span>}
            {tema.verBs && rate > 0 && <span className="cat-chip num">Bs {formatCents(rate)} por $1</span>}
          </div>
        </div>
      </header>

      <div className="cat-cuerpo">
        {(tema.horario || tema.direccion || tema.instagram || m.whatsapp) && (
          <div className="cat-info">
            {tema.horario && <span className="cat-dato"><Ico d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z" />{tema.horario}</span>}
            {tema.direccion && (tema.mapsUrl
              ? <a className="cat-dato" href={tema.mapsUrl} target="_blank" rel="noreferrer"><Ico d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />{tema.direccion}<small>Ver mapa</small></a>
              : <span className="cat-dato"><Ico d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />{tema.direccion}</span>)}
            {tema.instagram && <a className="cat-dato" href={`https://instagram.com/${tema.instagram}`} target="_blank" rel="noreferrer"><Ico d="M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm5 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm5.5-9.5h.01" />@{tema.instagram}</a>}
            {m.whatsapp && <a className="cat-dato wa" href={waLink(m.whatsapp, `Hola ${tenant.name}, vi su menú`)} target="_blank" rel="noreferrer"><Ico d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.3L3 21Z" />WhatsApp</a>}
          </div>
        )}

        {tema.anuncio && (
          <div className="cat-anuncio" role="note">
            <Ico d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Zm13-3a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14" />
            <span>{tema.anuncio}</span>
          </div>
        )}

        {!m.abierto && (
          <div className="cat-cerrado">
            <b>{tema.cerradoTexto || 'Ahora no estamos recibiendo pedidos por aquí'}</b>
            <p className="sm muted">Puedes ver el menú{m.whatsapp ? ' y escribirnos por WhatsApp para pedir' : ''}.</p>
            {m.whatsapp && <a className="btn ok sm" href={waLink(m.whatsapp, `Hola ${tenant.name}, quiero hacer un pedido`)} target="_blank" rel="noreferrer">Escribir por WhatsApp</a>}
          </div>
        )}
        {ultimo && (
          <button className="btn block" style={{ marginBottom: 10 }} onClick={() => nav(`/pedido/${ultimo}`)}>📦 Ver mi último pedido</button>
        )}

        {productos === 0 ? (
          <div className="cat-vacio">
            <div className="cat-vacio-ic"><Ico d="M4 11h16M5 11a7 7 0 0 1 14 0M3 15h18l-1 3H4l-1-3Z" /></div>
            <b>Estamos preparando nuestro menú</b>
            <p className="sm muted">Muy pronto vas a ver aquí todo lo que ofrecemos{m.whatsapp ? '. Mientras tanto, escríbenos por WhatsApp' : ''}.</p>
          </div>
        ) : (
          <MenuBrowser categories={m.categories} rate={tema.verBs ? rate : 0} cart={cart.lines} vista={tema.vista} buscador={tema.buscador}
            onPick={(p) => (m.abierto ? setPicking({ product: p }) : show(tema.cerradoTexto || 'Ahora no estamos recibiendo pedidos por aquí', 'err'))} />
        )}

        <footer className="cat-pie">Menú digital con <a href="/" target="_blank" rel="noreferrer">KiosFood</a></footer>
      </div>

      {cart.lines.length > 0 && !cartOpen && !picking && !checkout && m.abierto && (
        <button className="btn primary lg" onClick={() => setCartOpen(true)}
          style={{ position: 'fixed', left: 16, right: 16, bottom: 'calc(18px + env(safe-area-inset-bottom))', maxWidth: 528, margin: '0 auto', justifyContent: 'space-between', boxShadow: '0 12px 30px rgba(0,0,0,.45)', zIndex: 20 }}>
          <span className="row">
            <span style={{ background: 'var(--accent-ink)', color: 'var(--accent2)', borderRadius: 7, padding: '1px 8px' }}>{cartCount(cart.lines)}</span>
            Ver pedido
          </span>
          <span className="num">{fmtUsd(cartTotal(cart.lines))}{tema.verBs && rate > 0 && <span style={{ opacity: .7, fontWeight: 600 }}> · {fmtBsFromUsd(cartTotal(cart.lines), rate)}</span>}</span>
        </button>
      )}

      {picking && (
        <ProductSheet product={picking.product} rate={tema.verBs ? rate : 0} editing={picking.editing} onClose={() => setPicking(null)}
          onSave={(line) => {
            cart.upsert(line);
            setPicking(null);
            if (picking.editing) setCartOpen(true);
            else show(`${line.qty} × ${line.name} agregado`, 'ok');
          }} />
      )}
      {cartOpen && (
        <CartSheet lines={cart.lines} rate={tema.verBs ? rate : 0} tableName="para llevar" sending={false} error={null} sendLabel="Continuar"
          onClose={() => setCartOpen(false)} onQty={cart.setQty}
          onEdit={(l) => {
            const p = m.categories.flatMap((c) => c.products).find((x) => x.id === l.productId);
            if (p) { setCartOpen(false); setPicking({ product: p, editing: l }); }
          }}
          onSend={(note) => { setCartOpen(false); setCheckout({ note }); }} />
      )}
      {checkout && (
        <Checkout menu={m} slug={slug} lines={cart.lines} note={checkout.note} onClose={() => setCheckout(null)}
          onDone={(r) => {
            cart.clear();
            storage.set(`kf.ultimo.${slug}`, r.trackToken);
            nav(`/pedido/${r.trackToken}?nuevo=1`);
          }} />
      )}
      <Toast toast={toast} />
    </div>
  );
}

function Ico({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function Checkout({ menu, slug, lines, note, onClose, onDone }: {
  menu: MenuOnlineDTO; slug: string; lines: CartLine[]; note: string; onClose: () => void; onDone: (r: { order: OrderDTO; trackToken: string }) => void;
}) {
  const guardado = (() => { try { return JSON.parse(storage.get('kf.cliente') ?? '{}') as Partial<Cliente>; } catch { return {}; } })();
  const [tipo, setTipo] = useState<Tipo>(menu.deliveryEnabled && !menu.pickupEnabled ? 'DELIVERY' : guardado.address && menu.deliveryEnabled ? 'DELIVERY' : menu.pickupEnabled ? 'RETIRO' : 'DELIVERY');
  const [c, setC] = useState<Cliente>({
    name: guardado.name ?? '', phone: guardado.phone ?? '', address: guardado.address ?? '', addressRef: guardado.addressRef ?? '',
    zoneId: menu.zones.some((z) => z.id === guardado.zoneId) ? guardado.zoneId! : '',
  });
  const [pago, setPago] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rate = menu.tenant.rateBsCents;
  const zona = menu.zones.find((z) => z.id === c.zoneId);
  const fee = tipo === 'DELIVERY' ? zona?.feeCents ?? 0 : 0;
  const subtotal = cartTotal(lines);
  const total = subtotal + fee;
  const set = (k: keyof Cliente) => (e: React.ChangeEvent<HTMLInputElement>) => setC({ ...c, [k]: e.target.value });

  async function enviar() {
    setError(null);
    if (c.name.trim().length < 2) return setError('Escribe tu nombre');
    if (c.phone.replace(/\D/g, '').length < 7) return setError('Escribe tu teléfono para avisarte');
    if (tipo === 'DELIVERY') {
      if (menu.zones.length && !c.zoneId) return setError('Elige tu zona');
      if (c.address.trim().length < 5) return setError('Escribe la dirección de entrega');
    }
    setBusy(true);
    try {
      storage.set('kf.cliente', JSON.stringify(c));
      const r = await api<{ order: OrderDTO; trackToken: string }>(`/public/l/${slug}/orders`, {
        auth: false,
        body: {
          ...toOrderInput(lines, note),
          type: tipo, customerName: c.name, customerPhone: c.phone,
          ...(tipo === 'DELIVERY' ? { address: c.address, addressRef: c.addressRef || null, zoneId: c.zoneId || null } : {}),
          payNote: pago || null,
        },
      });
      onDone(r);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Sheet title="¿Cómo lo quieres?" onClose={onClose}
      footer={
        <>
          {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
          <button className="btn primary lg block" disabled={busy} onClick={enviar} style={{ justifyContent: 'space-between' }}>
            <span>{busy ? 'Enviando…' : 'Hacer pedido'}</span>
            <span className="num">{fmtUsd(total)}{rate > 0 && <span style={{ opacity: .7, fontWeight: 600 }}> · {fmtBsFromUsd(total, rate)}</span>}</span>
          </button>
        </>
      }>
      <div className="row" style={{ background: 'var(--s2)', borderRadius: 14, padding: 4 }}>
        {menu.pickupEnabled && (
          <button className="btn" onClick={() => setTipo('RETIRO')} aria-pressed={tipo === 'RETIRO'}
            style={{ flex: 1, background: tipo === 'RETIRO' ? 'var(--s1)' : 'transparent', borderColor: 'transparent', boxShadow: tipo === 'RETIRO' ? 'var(--shadow)' : 'none' }}>
            🛍️ Retiro en el local
          </button>
        )}
        {menu.deliveryEnabled && (
          <button className="btn" onClick={() => setTipo('DELIVERY')} aria-pressed={tipo === 'DELIVERY'}
            style={{ flex: 1, background: tipo === 'DELIVERY' ? 'var(--s1)' : 'transparent', borderColor: 'transparent', boxShadow: tipo === 'DELIVERY' ? 'var(--shadow)' : 'none' }}>
            🛵 Delivery
          </button>
        )}
      </div>

      <div className="stack" style={{ marginTop: 14 }}>
        <div>
          <label className="label" htmlFor="ck-nombre">Tu nombre</label>
          <input id="ck-nombre" className="input" autoComplete="name" maxLength={60} value={c.name} onChange={set('name')} placeholder="Ej: María Pérez" />
        </div>
        <div>
          <label className="label" htmlFor="ck-tel">Teléfono (WhatsApp)</label>
          <input id="ck-tel" className="input" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={c.phone} onChange={set('phone')} placeholder="0414-555-1234" />
        </div>
        {tipo === 'DELIVERY' && (
          <>
            {menu.zones.length > 0 && (
              <div>
                <div className="label">Zona</div>
                <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {menu.zones.map((z) => (
                    <button key={z.id} type="button" className={`chip${c.zoneId === z.id ? ' on' : ''}`} aria-pressed={c.zoneId === z.id} onClick={() => setC({ ...c, zoneId: z.id })}>
                      {z.name} · {z.feeCents ? fmtUsd(z.feeCents) : 'gratis'}
                    </button>
                  ))}
                </div>
                <p className="xs dim" style={{ marginTop: 6 }}>¿No ves tu zona? Escríbenos por WhatsApp antes de pedir.</p>
              </div>
            )}
            <div>
              <label className="label" htmlFor="ck-dir">Dirección</label>
              <input id="ck-dir" className="input" autoComplete="street-address" maxLength={200} value={c.address} onChange={set('address')} placeholder="Calle, edificio o casa, piso y apto" />
            </div>
            <div>
              <label className="label" htmlFor="ck-ref">Punto de referencia (opcional)</label>
              <input id="ck-ref" className="input" maxLength={200} value={c.addressRef} onChange={set('addressRef')} placeholder="Ej: frente a la farmacia, portón negro" />
            </div>
          </>
        )}
        <div>
          <div className="label">¿Cómo vas a pagar?</div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {PAGOS.map((p) => (
              <button key={p} type="button" className={`chip${pago === p ? ' on' : ''}`} aria-pressed={pago === p} onClick={() => setPago(pago === p ? '' : p)}>{p}</button>
            ))}
          </div>
          {pago === 'Efectivo $' && (
            <input className="input" style={{ marginTop: 8 }} maxLength={60} placeholder="¿Con cuánto pagas? (para llevarte el cambio)"
              onChange={(e) => setPago(e.target.value ? `Efectivo $, paga con ${e.target.value}` : 'Efectivo $')} />
          )}
          <p className="xs dim" style={{ marginTop: 6 }}>Si pagas por pago móvil o Zelle, después de pedir te mostramos los datos para reportarlo.</p>
        </div>

        <div className="card" style={{ background: 'var(--s2)', padding: 12 }}>
          <div className="row sm"><span className="muted" style={{ flex: 1 }}>Productos</span><span className="num">{fmtUsd(subtotal)}</span></div>
          {tipo === 'DELIVERY' && (
            <div className="row sm" style={{ marginTop: 4 }}>
              <span className="muted" style={{ flex: 1 }}>Delivery{zona ? ` · ${zona.name}` : ''}</span>
              <span className="num">{zona ? fmtUsd(fee) : menu.zones.length ? 'elige tu zona' : 'a convenir'}</span>
            </div>
          )}
          <div className="row" style={{ marginTop: 6, fontWeight: 800 }}><span style={{ flex: 1 }}>Total</span><span className="num">{fmtUsd(total)}</span></div>
          {rate > 0 && <div className="xs dim num" style={{ textAlign: 'right' }}>{fmtBsFromUsd(total, rate)}</div>}
        </div>
        <p className="xs dim" style={{ textAlign: 'center' }}>Tus datos solo se usan para atender tu pedido. <a href="/privacidad" target="_blank" rel="noreferrer">Privacidad</a></p>
      </div>
    </Sheet>
  );
}
