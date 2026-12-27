import {monthGrid,moveMonth} from './month-model.js';
import {addCivilMonths,addCivilDays} from '../data/dates.js';

// Include the outer mini-calendar spillover so selection stays usable in
// January and December without issuing additional, inconsistent queries.
export function yearRange(date){
  const first=date.slice(0,4)+'-01-01',last=date.slice(0,4)+'-12-01';
  return {startDate:monthGrid(first).startDate,endDateExclusive:monthGrid(last).endDateExclusive};
}
export function moveYear(selection,direction){return moveMonth(selection,direction*12);}
export function yearMonths(date,events){
  const start=date.slice(0,4)+'-01-01';
  return Array.from({length:12},(_,i)=>{
    const month=addCivilMonths(start,i),grid=monthGrid(month),end=addCivilMonths(month,1);
    const overlapping=events.filter(e=>e.startDate<end&&e.lastDate>=month);
    const counts=new Map();
    for(const e of overlapping){
      const first=e.startDate<month?month:e.startDate,last=e.lastDate>=end?addCivilDays(end,-1):e.lastDate;
      for(let day=first;;day=addCivilDays(day,1)){
        counts.set(day,(counts.get(day)??0)+1);
        if(day===last)break;
      }
    }
    return {month,weeks:grid.weeks,count:overlapping.length,counts};
  });
}
