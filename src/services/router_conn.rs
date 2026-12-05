use loco_rs::prelude::*;
use sea_orm::EntityTrait;

use crate::{
    crypto::decrypt_secret,
    mikrotik::RouterosClient,
    models::routers,
};

pub async fn get_router(db: &DatabaseConnection, router_id: i32) -> Result<routers::Model> {
    routers::Entity::find_by_id(router_id)
        .one(db)
        .await?
        .ok_or_else(|| Error::NotFound)
}

pub async fn connect_router(db: &DatabaseConnection, router_id: i32) -> Result<(routers::Model, RouterosClient)> {
    let router = get_router(db, router_id).await?;
    let password = decrypt_secret(&router.api_password_enc)
        .map_err(|_e| Error::InternalServerError)?;
    let client = RouterosClient::connect(
        &router.host,
        router.port as u16,
        router.use_ssl,
        &router.api_user,
        &password,
    )
    .await
    .map_err(|e| Error::BadRequest(format!("RouterOS connection failed: {e}")))?;

    Ok((router, client))
}
