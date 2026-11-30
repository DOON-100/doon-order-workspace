using System;
using System.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public static class OrderSalesperson {
  public static string Read(SourceSheet sheet,int row,IEnumerable<int> columns,out string issue){
   var cells=columns.Select(c=>sheet.Get(row,c)).ToList();issue="";
   if(cells.Any(c=>!string.IsNullOrEmpty(c.Formula))){issue="原单业务员含公式，请选择业务员";return "";}
   var names=cells.Select(c=>(c.Value??"").Trim()).Where(v=>v!="").Distinct().ToList();
   if(names.Count>1){issue="原单同一行业务员不一致，请选择业务员";return "";}return names.FirstOrDefault()??"";
  }
  public static string Issue(OrderDraft draft){
   string issue=draft.Lines.Select(l=>l.Source.SalespersonIssue).FirstOrDefault(v=>!string.IsNullOrWhiteSpace(v));if(issue!=null)return issue;
   return Names(draft).Count>1?"原单包含多个业务员，请拆分订单或选择本批业务员":"";
  }
  static List<string> Names(OrderDraft draft){return draft.Lines.Select(l=>(l.Source.Salesperson??"").Trim()).Where(v=>v!="").Distinct().ToList();}
  public static bool Fill(OrderDraft draft){if(!string.IsNullOrWhiteSpace(draft.Settings.Salesperson)||Issue(draft)!="")return false;var names=Names(draft);if(names.Count!=1)return false;draft.Settings.Salesperson=names[0];return true;}
  internal static OrderDraft WithSelection(OrderDraft draft,string name){
   var updated=AccountFlow.For(draft,draft.Account);
   updated.Settings.Salesperson=name;
   updated.ReviewHash=updated.ReviewedBy=updated.ReviewedAt="";
   if(updated.AccountStates!=null)foreach(var state in updated.AccountStates.Values){
    state.Settings.Salesperson=name;
    state.ReviewHash=state.ReviewedBy=state.ReviewedAt="";
   }
   return updated;
  }
 }
}
