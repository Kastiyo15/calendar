import {bindDialog} from '../../vendor/dashboard-core-1.0.0/js/ui/dialog.js';
import {formatCivilDate} from '../data/dates.js';
export const PAYMENT_DETAIL_IDS=['payment-dialog','payment-dialog-title','payment-close','payment-date','payment-total','payment-items','payment-status'];
const FREQUENCY={weekly:'Weekly',fortnightly:'Every 2 weeks',fourweekly:'Every 4 weeks',monthly:'Monthly',quarterly:'Quarterly',yearly:'Yearly'};
export function createPaymentDetails({doc=document,consumer,bind=bindDialog,focusFallback=()=>{}}={}){
  const $=id=>doc.getElementById(id),dialog=$('payment-dialog'),items=$('payment-items'),total=$('payment-total'),status=$('payment-status');
  const modal=bind(dialog,{heading:$('payment-dialog-title'),backdrop:false});
  let date=null,origin=null;
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const clear=()=>{items.replaceChildren();total.textContent='';total.hidden=true;status.textContent='';};
  function refresh(){
    if(!date)return;
    clear();
    const r=consumer.details(date);
    if(!r.ok){
      status.textContent=r.reason==='missing'?'Enable “Share payment names and amounts” in Money Map Settings to see individual payments.':r.reason==='disabled'||r.reason==='not-available'?'This payment day is no longer available.':'Payment details are unavailable. Open Money Map to refresh.';
      return;
    }
    const money=pence=>new Intl.NumberFormat('en-GB',{style:'currency',currency:r.currency}).format(pence/100);
    total.hidden=false;
    total.textContent=money(r.payments.reduce((sum,p)=>sum+p.pence,0))+' scheduled total';
    items.replaceChildren(...r.payments.map(p=>{
      const item=el('li','payment-item'),body=el('div','payment-item-body');
      body.append(el('strong','payment-name',p.name),el('span','muted payment-meta',(p.kind==='subscription'?'Subscription':'Expense')+' · '+FREQUENCY[p.frequency]));
      item.append(body,el('strong','payment-amount',money(p.pence)));return item;
    }));
  }
  function open(event,trigger){
    if(!event?.readOnly||event.calendarId!=='feed:money-map'||dialog.open)return;
    date=event.startDate;origin=trigger;$('payment-date').textContent=formatCivilDate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    refresh();modal.open(trigger);
  }
  function close(){modal.close();clear();date=null;}
  $('payment-close').addEventListener('click',close);
  dialog.addEventListener('close',()=>{if(dialog.open)return;clear();date=null;if(origin&&!origin.isConnected)focusFallback();origin=null;});
  return {open,close,refresh,get isOpen(){return dialog.open;}};
}
