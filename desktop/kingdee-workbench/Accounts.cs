using System;
using System.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public sealed class AccountState {
  public OrderSettings Settings=new OrderSettings();public string ReviewHash="",ReviewedBy="",ReviewedAt="",ProductReviewHash="",ProductReviewedBy="",ProductReviewedAt="";
 }
 public static class AccountFlow {
  public static string Key(string account){if(account!="doon"&&account!="moni")throw new ArgumentException("未知账套");return account;}
  public static string Name(string account){return Key(account)=="moni"?"魔你账套":"度昂账套";}
  static T Copy<T>(T value){return PriceParser.Json.Deserialize<T>(PriceParser.Json.Serialize(value));}
  static void CommonSettings(OrderSettings from,OrderSettings to){to.BillDate=from.BillDate;to.DeliveryDate=from.DeliveryDate;to.Salesperson=from.Salesperson;to.BusinessType=from.BusinessType;to.PcsUnit=from.PcsUnit;to.Warehouse=from.Warehouse;}
  public static AccountState Capture(OrderDraft draft){return new AccountState{Settings=Copy(draft.Settings),ReviewHash=draft.ReviewHash,ReviewedBy=draft.ReviewedBy,ReviewedAt=draft.ReviewedAt,ProductReviewHash=draft.ProductReviewHash,ProductReviewedBy=draft.ProductReviewedBy,ProductReviewedAt=draft.ProductReviewedAt};}
  static void Apply(OrderDraft draft,AccountState state){draft.Settings=Copy(state.Settings);draft.ReviewHash=state.ReviewHash;draft.ReviewedBy=state.ReviewedBy;draft.ReviewedAt=state.ReviewedAt;draft.ProductReviewHash=state.ProductReviewHash;draft.ProductReviewedBy=state.ProductReviewedBy;draft.ProductReviewedAt=state.ProductReviewedAt;}
  public static void Switch(OrderDraft draft,string account){Key(account);if(draft.Account==account)return;if(draft.AccountStates==null)draft.AccountStates=new Dictionary<string,AccountState>();draft.AccountStates[draft.Account]=Capture(draft);AccountState state;
   if(!draft.AccountStates.TryGetValue(account,out state)){var settings=new OrderSettings{Salesperson=draft.Settings.Salesperson,BillDate=draft.Settings.BillDate,DeliveryDate=draft.Settings.DeliveryDate};if(account=="moni"){settings.Currency="美金";settings.Rate="1";settings.Factor="1";settings.Tax="0";}state=new AccountState{Settings=settings};}
   CommonSettings(draft.Settings,state.Settings);draft.Account=account;Apply(draft,state);
  }
  public static OrderDraft For(OrderDraft draft,string account){var copy=Copy(draft);Switch(copy,account);return copy;}
  public static void Store(OrderDraft draft,OrderDraft accountDraft){if(draft.Id!=accountDraft.Id)throw new ArgumentException("订单不一致");if(draft.AccountStates==null)draft.AccountStates=new Dictionary<string,AccountState>();draft.AccountStates[accountDraft.Account]=Capture(accountDraft);if(draft.Account==accountDraft.Account)Apply(draft,draft.AccountStates[accountDraft.Account]);else CommonSettings(accountDraft.Settings,draft.Settings);
   if(draft.ProductInputs==null)draft.ProductInputs=new List<ProductInput>();var incoming=(accountDraft.ProductInputs??new List<ProductInput>()).Where(p=>p.Account==accountDraft.Account).Select(p=>Copy(p)).ToList();draft.ProductInputs.RemoveAll(p=>p.Account==accountDraft.Account);foreach(var row in incoming)foreach(var peer in draft.ProductInputs.Where(p=>PriceParser.Key(p.Code)==PriceParser.Key(row.Code)))ProductInput.CopyCommon(row,peer);draft.ProductInputs.AddRange(incoming);
  }
  public static void SetProducts(OrderDraft draft,IEnumerable<ProductInput> inputs){if(draft.ProductInputs==null)draft.ProductInputs=new List<ProductInput>();foreach(var input in inputs){input.Account=draft.Account;draft.ProductInputs.RemoveAll(p=>p.Account==draft.Account&&PriceParser.Key(p.Code)==PriceParser.Key(input.Code));foreach(var peer in draft.ProductInputs.Where(p=>PriceParser.Key(p.Code)==PriceParser.Key(input.Code)))ProductInput.CopyCommon(input,peer);draft.ProductInputs.Add(Copy(input));}}
 }
}
