use loco_rs::cli;
use managisp::{app::App, env_bridge};
use migration::Migrator;

fn main() -> loco_rs::Result<()> {
    env_bridge::init_env();

    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(loco_rs::Error::IO)?
        .block_on(cli::main::<App, Migrator>())
}
